import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialStoreState } from './roomLogic.ts';
import {
  addDmMessageRecord,
  addGroupMemberRecord,
  addGroupMessageRecord,
  areFriends,
  buildSocialOverviewForUser,
  claimUniqueUsername,
  createPrivateGroupRecord,
  getOrCreateDmThreadRecord,
  launchGroupCallRecord,
  markDmThreadRead,
  respondFriendRequestRecord,
  searchUsersForSocial,
  sendFriendRequestRecord,
} from './socialLogic.ts';

function seedUsers() {
  const state = createInitialStoreState();
  state.profiles.u1 = {
    uid: 'u1',
    username: 'AliceFox',
    emailLower: 'alice@example.com',
    avatarUrl: '',
    bio: '',
    status: 'online',
    isGuest: false,
    soundboardMuted: false,
    soundboardVolume: 0.8,
  };
  state.profiles.u2 = {
    uid: 'u2',
    username: 'BrunoWolf',
    emailLower: 'bruno@example.com',
    avatarUrl: '',
    bio: '',
    status: 'online',
    isGuest: false,
    soundboardMuted: false,
    soundboardVolume: 0.8,
  };
  state.profiles.u3 = {
    uid: 'u3',
    username: 'ClaraLynx',
    emailLower: 'clara@example.com',
    avatarUrl: '',
    bio: '',
    status: 'away',
    isGuest: false,
    soundboardMuted: false,
    soundboardVolume: 0.8,
  };
  claimUniqueUsername(state, 'u1', 'AliceFox');
  claimUniqueUsername(state, 'u2', 'BrunoWolf');
  claimUniqueUsername(state, 'u3', 'ClaraLynx');
  return state;
}

test('unique username enforcement prevents duplicates across users case-insensitively', () => {
  const state = seedUsers();
  const collision = claimUniqueUsername(state, 'u2', '  alicefox  ');
  assert.equal(collision.ok, false);
  if (!collision.ok) assert.equal(collision.status, 409);

  const ownCaseChange = claimUniqueUsername(state, 'u1', 'aliceFOX');
  assert.equal(ownCaseChange.ok, true);
});

test('searchUsersForSocial finds by username and exact email without leaking PII', () => {
  const state = seedUsers();
  const byEmail = searchUsersForSocial(state, 'u1', 'bruno@example.com');
  assert.equal(byEmail.length, 1);
  assert.equal(byEmail[0].uid, 'u2');
  assert.equal('emailLower' in byEmail[0], false);

  const partialEmail = searchUsersForSocial(state, 'u1', '@example.com');
  assert.equal(partialEmail.length, 0);

  const byName = searchUsersForSocial(state, 'u1', 'clara');
  assert.equal(byName.length, 1);
  assert.equal(byName[0].uid, 'u3');
});

test('friend requests, reciprocal acceptance, and real-time DM unread counts work end to end', () => {
  const state = seedUsers();
  const reqRes = sendFriendRequestRecord(state, 'u1', 'u2');
  assert.equal(reqRes.ok, true);
  if (!reqRes.ok) return;

  const acceptRes = respondFriendRequestRecord(state, 'u2', reqRes.request.id, 'accept');
  assert.equal(acceptRes.ok, true);
  assert.equal(areFriends(state, 'u1', 'u2'), true);

  const dmThread = getOrCreateDmThreadRecord(state, 'u1', 'u2');
  assert.equal(dmThread.ok, true);
  if (!dmThread.ok) return;

  const msg = addDmMessageRecord(state, dmThread.thread.id, 'u1', 'Hey Bruno!');
  assert.equal(msg.ok, true);

  const overviewU2 = buildSocialOverviewForUser(state, 'u2');
  assert.equal(overviewU2.dmThreads[0].unreadCount, 1);
  assert.equal(markDmThreadRead(state, dmThread.thread.id, 'u2'), true);
  assert.equal(buildSocialOverviewForUser(state, 'u2').dmThreads[0].unreadCount, 0);
});

test('private groups support members, messages, and quick room call launch', () => {
  const state = seedUsers();
  const grp = createPrivateGroupRecord(state, 'u1', 'Night Squad', ['u2']);
  assert.equal(grp.ok, true);
  if (!grp.ok) return;

  const added = addGroupMemberRecord(state, grp.group.id, 'u1', 'u3');
  assert.equal(added.ok, true);
  assert.deepEqual(grp.group.memberIds, ['u1', 'u2', 'u3']);

  const sent = addGroupMessageRecord(state, grp.group.id, 'u2', 'Ready for call?');
  assert.equal(sent.ok, true);

  const call = launchGroupCallRecord(state, grp.group.id, 'u1');
  assert.equal(call.ok, true);
  if (!call.ok) return;
  assert.equal(call.room.isPublic, false);
  assert.equal(call.room.admittedUids.includes('u3'), true);
  assert.equal(grp.group.activeRoomId, call.room.id);
});
