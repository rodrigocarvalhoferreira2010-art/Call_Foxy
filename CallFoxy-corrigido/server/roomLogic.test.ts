import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialStoreState,
  createRoomRecord,
  listVisibleRooms,
  verifyRoomJoinAccess,
  applyHostRoomUpdate,
  banParticipantFromRoom,
  unbanParticipantFromRoom,
  validateAudioUploadBuffer,
  validateImageUploadBuffer,
  verifyPasscode,
  hashPasscode,
} from './roomLogic.ts';

test('private rooms never leak in listVisibleRooms to non-admitted users', () => {
  const state = createInitialStoreState();
  const created = createRoomRecord(
    state,
    { uid: 'host_1', username: 'HostFox' },
    {
      name: 'Secret Bunker',
      description: 'Private strategy call',
      isPublic: false,
      passcode: 'fox999',
      maxParticipants: 4,
      theme: 'midnight',
      allowScreenShare: true,
      allowSoundboard: false,
    }
  );
  assert.equal(created.ok, true);
  const live = new Map<string, number>();

  const strangerList = listVisibleRooms(state, 'stranger_2', live);
  assert.equal(strangerList.some((r) => r.name === 'Secret Bunker'), false);

  const hostList = listVisibleRooms(state, 'host_1', live);
  assert.equal(hostList.some((r) => r.name === 'Secret Bunker'), true);
});

test('passcode hashing and private invite code validation work securely', () => {
  const hash = hashPasscode('alpha123');
  assert.equal(verifyPasscode('alpha123', hash), true);
  assert.equal(verifyPasscode('wrong', hash), false);

  const state = createInitialStoreState();
  const res = createRoomRecord(
    state,
    { uid: 'host_1', username: 'HostFox' },
    {
      name: 'Private Vault',
      isPublic: false,
      passcode: 'vault77',
      maxParticipants: 4,
      theme: 'ember',
      allowScreenShare: true,
      allowSoundboard: true,
    }
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const denied = verifyRoomJoinAccess(res.room, 'guest_2', 1, { passcode: 'vault77' });
  assert.equal(denied.ok, false);

  const allowedByInvite = verifyRoomJoinAccess(res.room, 'guest_2', 1, { inviteCode: res.room.inviteCode });
  assert.equal(allowedByInvite.ok, true);
});

test('host-only moderation blocks non-hosts and enforces bans', () => {
  const state = createInitialStoreState();
  const res = createRoomRecord(
    state,
    { uid: 'host_1', username: 'HostFox' },
    {
      name: 'Mod Test Room',
      isPublic: true,
      maxParticipants: 5,
      theme: 'crimson',
      allowScreenShare: true,
      allowSoundboard: true,
    }
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const nonHostUpdate = applyHostRoomUpdate(res.room, 'intruder_9', { name: 'Hacked' });
  assert.equal(nonHostUpdate.ok, false);

  const nonHostBan = banParticipantFromRoom(res.room, 'intruder_9', { uid: 'guest_3', username: 'Guest3' });
  assert.equal(nonHostBan.ok, false);

  const hostBan = banParticipantFromRoom(res.room, 'host_1', { uid: 'guest_3', username: 'Guest3', reason: 'Spam' });
  assert.equal(hostBan.ok, true);

  const rejoinWhileBanned = verifyRoomJoinAccess(res.room, 'guest_3', 1, {});
  assert.equal(rejoinWhileBanned.ok, false);

  const unban = unbanParticipantFromRoom(res.room, 'host_1', 'guest_3');
  assert.equal(unban.ok, true);

  const rejoinAfterUnban = verifyRoomJoinAccess(res.room, 'guest_3', 1, {});
  assert.equal(rejoinAfterUnban.ok, true);
});

test('audio and image magic-byte validation rejects disguised payloads', () => {
  const fakeScript = Buffer.from('<script>alert(1)</script>', 'utf8');
  assert.equal(validateAudioUploadBuffer(fakeScript, 'audio/mpeg').ok, false);
  assert.equal(validateImageUploadBuffer(fakeScript).ok, false);

  const validWav = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00,
    0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20,
  ]);
  const audioRes = validateAudioUploadBuffer(validWav, 'audio/wav');
  assert.equal(audioRes.ok, true);

  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const imgRes = validateImageUploadBuffer(validPng);
  assert.equal(imgRes.ok, true);
});

test('passcode-protected public rooms enforce passcode verification on server', () => {
  const state = createInitialStoreState();
  const res = createRoomRecord(
    state,
    { uid: 'host_1', username: 'HostFox' },
    {
      name: 'Passcode Lounge',
      isPublic: true,
      passcode: 'pass4321',
      maxParticipants: 4,
      theme: 'ember',
      allowScreenShare: true,
      allowSoundboard: true,
    }
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(verifyRoomJoinAccess(res.room, 'guest_2', 1, {}).ok, false);
  assert.equal(verifyRoomJoinAccess(res.room, 'guest_2', 1, { passcode: 'wrong' }).ok, false);
  assert.equal(verifyRoomJoinAccess(res.room, 'guest_2', 1, { passcode: 'pass4321' }).ok, true);
});
