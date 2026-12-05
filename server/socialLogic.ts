import crypto from 'node:crypto';
import type {
  DirectMessageRecord,
  DirectThreadSummary,
  FriendRequestRecord,
  GroupChatSummary,
  GroupMessageRecord,
  PublicUserSummary,
} from '../src/types/callfoxy.ts';
import {
  BLUEPRINT_CONSTRAINTS,
  normalizeUsernameKey,
  sanitizePlainText,
  validateChatMessage,
  validateGroupName,
  validateUsername,
} from '../src/utils/validation.ts';
import {
  createRoomRecord,
  type StoredDmThread,
  type StoredGroupChat,
  type StoredProfile,
  type StoredRoom,
  type StoreState,
} from './roomLogic.ts';

export interface LivePresenceInfo {
  online: boolean;
  activeRoomId: string | null;
}

export function ensureSocialStore(state: StoreState): void {
  if (!state.usernames) state.usernames = {};
  if (!state.friendRequests) state.friendRequests = {};
  if (!state.friends) state.friends = {};
  if (!state.dmThreads) state.dmThreads = {};
  if (!state.groups) state.groups = {};

  // Backfill username claims from persisted profiles if missing
  for (const profile of Object.values(state.profiles)) {
    const key = normalizeUsernameKey(profile.username);
    if (key && !state.usernames[key]) {
      state.usernames[key] = profile.uid;
    }
  }
}

export function releaseUsernameClaim(state: StoreState, uid: string): void {
  ensureSocialStore(state);
  for (const [key, ownerUid] of Object.entries(state.usernames!)) {
    if (ownerUid === uid) {
      delete state.usernames![key];
    }
  }
}

export function claimUniqueUsername(
  state: StoreState,
  uid: string,
  rawUsername: unknown,
  options?: { autoDisambiguate?: boolean }
): { ok: true; username: string } | { ok: false; status: number; error: string } {
  ensureSocialStore(state);
  const check = validateUsername(rawUsername);
  if (!check.ok) {
    return { ok: false, status: 400, error: check.error };
  }

  let candidate = check.value;
  let key = normalizeUsernameKey(candidate);
  const existingOwner = state.usernames![key];

  if (existingOwner && existingOwner !== uid) {
    if (!options?.autoDisambiguate) {
      return {
        ok: false,
        status: 409,
        error: 'This username is already taken. Choose a unique username.',
      };
    }
    const suffix = `_${uid.slice(-4).toLowerCase()}`;
    candidate = `${candidate.slice(0, Math.max(2, BLUEPRINT_CONSTRAINTS.USERNAME_MAX_LEN - suffix.length))}${suffix}`;
    key = normalizeUsernameKey(candidate);
    let attempts = 0;
    while (state.usernames![key] && state.usernames![key] !== uid && attempts < 10) {
      const rand = crypto.randomBytes(2).toString('hex');
      candidate = `${check.value.slice(0, 20)}_${rand}`;
      key = normalizeUsernameKey(candidate);
      attempts++;
    }
  }

  releaseUsernameClaim(state, uid);
  state.usernames![key] = uid;
  return { ok: true, username: candidate };
}

export function getDmThreadId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export function toPublicUserSummary(
  profile: StoredProfile,
  presenceMap?: Map<string, LivePresenceInfo>
): PublicUserSummary {
  const live = presenceMap?.get(profile.uid);
  const online = live?.online ?? false;
  const activeRoomId = live?.activeRoomId ?? null;
  const effectiveStatus = activeRoomId ? 'in-call' : profile.status;

  return {
    uid: profile.uid,
    username: profile.username,
    avatarUrl: profile.avatarUrl,
    bio: profile.bio,
    status: effectiveStatus,
    isGuest: profile.isGuest,
    online,
    activeRoomId,
  };
}

function fallbackPublicSummary(uid: string): PublicUserSummary {
  return {
    uid,
    username: 'CallFoxyUser',
    avatarUrl: '/src/assets/images/avatar_fox_orange_1796410113166.jpg',
    bio: '',
    status: 'online',
    isGuest: false,
    online: false,
    activeRoomId: null,
  };
}

export function searchUsersForSocial(
  state: StoreState,
  callerUid: string,
  queryRaw: unknown,
  presenceMap?: Map<string, LivePresenceInfo>
): PublicUserSummary[] {
  ensureSocialStore(state);
  if (typeof queryRaw !== 'string') return [];
  const trimmed = queryRaw.trim().toLowerCase();
  if (trimmed.length < 2) return [];

  const isEmailQuery = trimmed.includes('@');
  const results: PublicUserSummary[] = [];

  for (const profile of Object.values(state.profiles)) {
    if (profile.uid === callerUid) continue;
    const matched = isEmailQuery
      ? profile.emailLower === trimmed
      : normalizeUsernameKey(profile.username).includes(trimmed);
    if (matched) {
      results.push(toPublicUserSummary(profile, presenceMap));
      if (results.length >= 15) break;
    }
  }

  return results.sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));
}

export function areFriends(state: StoreState, uidA: string, uidB: string): boolean {
  ensureSocialStore(state);
  return Boolean(state.friends![uidA]?.includes(uidB));
}

function addBidirectionalFriend(state: StoreState, uidA: string, uidB: string): void {
  ensureSocialStore(state);
  if (!state.friends![uidA]) state.friends![uidA] = [];
  if (!state.friends![uidB]) state.friends![uidB] = [];
  if (!state.friends![uidA].includes(uidB)) state.friends![uidA].push(uidB);
  if (!state.friends![uidB].includes(uidA)) state.friends![uidB].push(uidA);
}

export function sendFriendRequestRecord(
  state: StoreState,
  fromUid: string,
  targetUid: string
):
  | { ok: true; request: FriendRequestRecord; autoAccepted: boolean }
  | { ok: false; status: number; error: string } {
  ensureSocialStore(state);
  if (fromUid === targetUid) {
    return { ok: false, status: 400, error: 'You cannot send a friend request to yourself.' };
  }
  const fromProfile = state.profiles[fromUid];
  const targetProfile = state.profiles[targetUid];
  if (!fromProfile || !targetProfile) {
    return { ok: false, status: 404, error: 'User profile not found.' };
  }
  if (areFriends(state, fromUid, targetUid)) {
    return { ok: false, status: 409, error: 'You are already friends with this user.' };
  }

  // If reciprocal pending request exists, accept it automatically
  const reciprocal = Object.values(state.friendRequests!).find(
    (r) => r.fromUid === targetUid && r.toUid === fromUid && r.status === 'pending'
  );
  if (reciprocal) {
    reciprocal.status = 'accepted';
    reciprocal.updatedAt = new Date().toISOString();
    addBidirectionalFriend(state, fromUid, targetUid);
    return { ok: true, request: reciprocal, autoAccepted: true };
  }

  // Return existing outgoing pending request idempotently
  const existingOutgoing = Object.values(state.friendRequests!).find(
    (r) => r.fromUid === fromUid && r.toUid === targetUid && r.status === 'pending'
  );
  if (existingOutgoing) {
    return { ok: true, request: existingOutgoing, autoAccepted: false };
  }

  const now = new Date().toISOString();
  const req: FriendRequestRecord = {
    id: `freq_${crypto.randomBytes(6).toString('hex')}`,
    fromUid,
    fromUsername: fromProfile.username,
    fromAvatar: fromProfile.avatarUrl,
    toUid: targetUid,
    toUsername: targetProfile.username,
    toAvatar: targetProfile.avatarUrl,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  state.friendRequests![req.id] = req;
  return { ok: true, request: req, autoAccepted: false };
}

export function respondFriendRequestRecord(
  state: StoreState,
  callerUid: string,
  requestId: string,
  action: 'accept' | 'decline'
): { ok: true; request: FriendRequestRecord } | { ok: false; status: number; error: string } {
  ensureSocialStore(state);
  const req = state.friendRequests![requestId];
  if (!req) {
    return { ok: false, status: 404, error: 'Friend request not found.' };
  }
  if (req.toUid !== callerUid) {
    return { ok: false, status: 403, error: 'Only the recipient can respond to this request.' };
  }
  if (req.status !== 'pending') {
    return { ok: false, status: 409, error: 'Friend request has already been processed.' };
  }

  req.status = action === 'accept' ? 'accepted' : 'declined';
  req.updatedAt = new Date().toISOString();
  if (action === 'accept') {
    addBidirectionalFriend(state, req.fromUid, req.toUid);
  }
  return { ok: true, request: req };
}

export function removeFriendshipRecord(state: StoreState, callerUid: string, friendUid: string): void {
  ensureSocialStore(state);
  if (state.friends![callerUid]) {
    state.friends![callerUid] = state.friends![callerUid].filter((id) => id !== friendUid);
  }
  if (state.friends![friendUid]) {
    state.friends![friendUid] = state.friends![friendUid].filter((id) => id !== callerUid);
  }
}

export function getOrCreateDmThreadRecord(
  state: StoreState,
  uidA: string,
  uidB: string
): { ok: true; thread: StoredDmThread } | { ok: false; status: number; error: string } {
  ensureSocialStore(state);
  if (uidA === uidB) {
    return { ok: false, status: 400, error: 'Cannot create a direct message thread with yourself.' };
  }
  if (!state.profiles[uidA] || !state.profiles[uidB]) {
    return { ok: false, status: 404, error: 'User profile not found.' };
  }
  const threadId = getDmThreadId(uidA, uidB);
  const existing = state.dmThreads![threadId];
  if (existing) return { ok: true, thread: existing };

  const sorted = [uidA, uidB].sort() as [string, string];
  const created: StoredDmThread = {
    id: threadId,
    participantIds: sorted,
    messages: [],
    unreadBy: { [sorted[0]]: 0, [sorted[1]]: 0 },
    updatedAt: new Date().toISOString(),
  };
  state.dmThreads![threadId] = created;
  return { ok: true, thread: created };
}

export function addDmMessageRecord(
  state: StoreState,
  threadId: string,
  senderUid: string,
  contentRaw: unknown
): { ok: true; message: DirectMessageRecord; thread: StoredDmThread } | { ok: false; status: number; error: string } {
  ensureSocialStore(state);
  const thread = state.dmThreads![threadId];
  if (!thread) {
    return { ok: false, status: 404, error: 'Direct message thread not found.' };
  }
  if (!thread.participantIds.includes(senderUid)) {
    return { ok: false, status: 403, error: 'Access denied to this conversation.' };
  }
  const validated = validateChatMessage(contentRaw);
  if (!validated.ok) {
    return { ok: false, status: 400, error: validated.error };
  }
  const sender = state.profiles[senderUid];
  const now = new Date().toISOString();
  const message: DirectMessageRecord = {
    id: `dm_${crypto.randomBytes(6).toString('hex')}`,
    threadId,
    senderId: senderUid,
    senderName: sender?.username || 'User',
    senderAvatar: sender?.avatarUrl || '',
    content: validated.value,
    createdAt: now,
  };
  thread.messages.push(message);
  if (thread.messages.length > 250) {
    thread.messages = thread.messages.slice(-250);
  }
  thread.updatedAt = now;
  for (const pid of thread.participantIds) {
    if (pid !== senderUid) {
      thread.unreadBy[pid] = (thread.unreadBy[pid] || 0) + 1;
    }
  }
  return { ok: true, message, thread };
}

export function markDmThreadRead(state: StoreState, threadId: string, callerUid: string): boolean {
  ensureSocialStore(state);
  const thread = state.dmThreads![threadId];
  if (!thread || !thread.participantIds.includes(callerUid)) return false;
  thread.unreadBy[callerUid] = 0;
  return true;
}

export function createPrivateGroupRecord(
  state: StoreState,
  ownerUid: string,
  nameRaw: unknown,
  memberIdsRaw: unknown
): { ok: true; group: StoredGroupChat } | { ok: false; status: number; error: string } {
  ensureSocialStore(state);
  const nameCheck = validateGroupName(nameRaw);
  if (!nameCheck.ok) {
    return { ok: false, status: 400, error: nameCheck.error };
  }
  const owner = state.profiles[ownerUid];
  if (!owner) {
    return { ok: false, status: 404, error: 'Owner profile not found.' };
  }

  const candidateIds = Array.isArray(memberIdsRaw) ? memberIdsRaw.filter((x): x is string => typeof x === 'string') : [];
  const uniqueMembers = new Set<string>([ownerUid]);
  for (const id of candidateIds) {
    if (state.profiles[id] && uniqueMembers.size < BLUEPRINT_CONSTRAINTS.GROUP_MAX_MEMBERS) {
      uniqueMembers.add(id);
    }
  }

  const now = new Date().toISOString();
  const groupId = `grp_${crypto.randomBytes(6).toString('hex')}`;
  const unreadBy: Record<string, number> = {};
  for (const id of uniqueMembers) unreadBy[id] = 0;

  const group: StoredGroupChat = {
    id: groupId,
    name: nameCheck.value,
    ownerId: ownerUid,
    memberIds: Array.from(uniqueMembers),
    activeRoomId: null,
    activeInviteCode: null,
    messages: [
      {
        id: `gmsg_${crypto.randomBytes(6).toString('hex')}`,
        groupId,
        senderId: ownerUid,
        senderName: owner.username,
        senderAvatar: owner.avatarUrl,
        type: 'system',
        content: `${owner.username} created private group "${nameCheck.value}".`,
        createdAt: now,
      },
    ],
    unreadBy,
    createdAt: now,
    updatedAt: now,
  };

  state.groups![groupId] = group;
  return { ok: true, group };
}

export function addGroupMemberRecord(
  state: StoreState,
  groupId: string,
  actorUid: string,
  targetUid: string
): { ok: true; group: StoredGroupChat; systemMessage: GroupMessageRecord | null } | { ok: false; status: number; error: string } {
  ensureSocialStore(state);
  const group = state.groups![groupId];
  if (!group) return { ok: false, status: 404, error: 'Group not found.' };
  if (!group.memberIds.includes(actorUid)) {
    return { ok: false, status: 403, error: 'Only group members can invite others.' };
  }
  const target = state.profiles[targetUid];
  if (!target) return { ok: false, status: 404, error: 'Target user not found.' };
  if (group.memberIds.includes(targetUid)) {
    return { ok: true, group, systemMessage: null };
  }
  if (group.memberIds.length >= BLUEPRINT_CONSTRAINTS.GROUP_MAX_MEMBERS) {
    return { ok: false, status: 400, error: `Group limit reached (${BLUEPRINT_CONSTRAINTS.GROUP_MAX_MEMBERS} members).` };
  }

  const actor = state.profiles[actorUid];
  const now = new Date().toISOString();
  group.memberIds.push(targetUid);
  group.unreadBy[targetUid] = 0;
  group.updatedAt = now;

  // Also admit new member if group has an active call room
  if (group.activeRoomId && state.rooms[group.activeRoomId]) {
    const room = state.rooms[group.activeRoomId];
    if (!room.admittedUids.includes(targetUid)) {
      room.admittedUids.push(targetUid);
    }
  }

  const sysMsg: GroupMessageRecord = {
    id: `gmsg_${crypto.randomBytes(6).toString('hex')}`,
    groupId,
    senderId: actorUid,
    senderName: actor?.username || 'User',
    senderAvatar: actor?.avatarUrl || '',
    type: 'system',
    content: `${actor?.username || 'Member'} added ${target.username} to the group.`,
    createdAt: now,
  };
  group.messages.push(sysMsg);
  return { ok: true, group, systemMessage: sysMsg };
}

export function removeGroupMemberRecord(
  state: StoreState,
  groupId: string,
  actorUid: string,
  targetUid: string
): { ok: true; deleted: boolean; group: StoredGroupChat | null } | { ok: false; status: number; error: string } {
  ensureSocialStore(state);
  const group = state.groups![groupId];
  if (!group) return { ok: false, status: 404, error: 'Group not found.' };
  if (actorUid !== targetUid && group.ownerId !== actorUid) {
    return { ok: false, status: 403, error: 'Only the group owner can remove other members.' };
  }
  group.memberIds = group.memberIds.filter((id) => id !== targetUid);
  delete group.unreadBy[targetUid];

  if (group.memberIds.length === 0) {
    delete state.groups![groupId];
    return { ok: true, deleted: true, group: null };
  }
  if (group.ownerId === targetUid) {
    group.ownerId = group.memberIds[0];
  }
  group.updatedAt = new Date().toISOString();
  return { ok: true, deleted: false, group };
}

export function addGroupMessageRecord(
  state: StoreState,
  groupId: string,
  senderUid: string,
  contentRaw: unknown
): { ok: true; message: GroupMessageRecord; group: StoredGroupChat } | { ok: false; status: number; error: string } {
  ensureSocialStore(state);
  const group = state.groups![groupId];
  if (!group) return { ok: false, status: 404, error: 'Group not found.' };
  if (!group.memberIds.includes(senderUid)) {
    return { ok: false, status: 403, error: 'You are not a member of this group.' };
  }
  const validated = validateChatMessage(contentRaw);
  if (!validated.ok) return { ok: false, status: 400, error: validated.error };

  const sender = state.profiles[senderUid];
  const now = new Date().toISOString();
  const message: GroupMessageRecord = {
    id: `gmsg_${crypto.randomBytes(6).toString('hex')}`,
    groupId,
    senderId: senderUid,
    senderName: sender?.username || 'User',
    senderAvatar: sender?.avatarUrl || '',
    type: 'chat',
    content: validated.value,
    createdAt: now,
  };
  group.messages.push(message);
  if (group.messages.length > 250) {
    group.messages = group.messages.slice(-250);
  }
  group.updatedAt = now;
  for (const mid of group.memberIds) {
    if (mid !== senderUid) {
      group.unreadBy[mid] = (group.unreadBy[mid] || 0) + 1;
    }
  }
  return { ok: true, message, group };
}

export function markGroupRead(state: StoreState, groupId: string, callerUid: string): boolean {
  ensureSocialStore(state);
  const group = state.groups![groupId];
  if (!group || !group.memberIds.includes(callerUid)) return false;
  group.unreadBy[callerUid] = 0;
  return true;
}

export function launchGroupCallRecord(
  state: StoreState,
  groupId: string,
  callerUid: string
):
  | { ok: true; room: StoredRoom; inviteCode: string; message: GroupMessageRecord; group: StoredGroupChat }
  | { ok: false; status: number; error: string } {
  ensureSocialStore(state);
  const group = state.groups![groupId];
  if (!group) return { ok: false, status: 404, error: 'Group not found.' };
  if (!group.memberIds.includes(callerUid)) {
    return { ok: false, status: 403, error: 'You are not a member of this group.' };
  }

  // Reuse active room if still open
  if (group.activeRoomId && state.rooms[group.activeRoomId] && state.rooms[group.activeRoomId].status === 'active') {
    const existingRoom = state.rooms[group.activeRoomId];
    for (const mid of group.memberIds) {
      if (!existingRoom.admittedUids.includes(mid)) existingRoom.admittedUids.push(mid);
    }
    const caller = state.profiles[callerUid];
    const now = new Date().toISOString();
    const callMsg: GroupMessageRecord = {
      id: `gmsg_${crypto.randomBytes(6).toString('hex')}`,
      groupId,
      senderId: callerUid,
      senderName: caller?.username || 'User',
      senderAvatar: caller?.avatarUrl || '',
      type: 'call',
      content: `${caller?.username || 'Member'} joined the active group call`,
      roomId: existingRoom.id,
      inviteCode: existingRoom.inviteCode,
      createdAt: now,
    };
    group.messages.push(callMsg);
    group.updatedAt = now;
    return { ok: true, room: existingRoom, inviteCode: existingRoom.inviteCode, message: callMsg, group };
  }

  const caller = state.profiles[callerUid];
  const created = createRoomRecord(state, { uid: callerUid, username: caller?.username || 'Host' }, {
    name: sanitizePlainText(group.name, BLUEPRINT_CONSTRAINTS.ROOM_NAME_MAX_LEN),
    description: `Private call for ${group.name}`,
    isPublic: false,
    passcode: '',
    maxParticipants: Math.min(12, Math.max(2, group.memberIds.length + 2)),
    theme: 'aurora',
    allowScreenShare: true,
    allowSoundboard: true,
  });
  if (!created.ok) return { ok: false, status: 400, error: created.error };

  for (const mid of group.memberIds) {
    if (!created.room.admittedUids.includes(mid)) {
      created.room.admittedUids.push(mid);
    }
  }

  const now = new Date().toISOString();
  group.activeRoomId = created.room.id;
  group.activeInviteCode = created.room.inviteCode;
  group.updatedAt = now;

  const callMsg: GroupMessageRecord = {
    id: `gmsg_${crypto.randomBytes(6).toString('hex')}`,
    groupId,
    senderId: callerUid,
    senderName: caller?.username || 'User',
    senderAvatar: caller?.avatarUrl || '',
    type: 'call',
    content: `${caller?.username || 'Member'} started a group call`,
    roomId: created.room.id,
    inviteCode: created.room.inviteCode,
    createdAt: now,
  };
  group.messages.push(callMsg);
  for (const mid of group.memberIds) {
    if (mid !== callerUid) {
      group.unreadBy[mid] = (group.unreadBy[mid] || 0) + 1;
    }
  }

  return { ok: true, room: created.room, inviteCode: created.room.inviteCode, message: callMsg, group };
}

export function buildSocialOverviewForUser(
  state: StoreState,
  callerUid: string,
  presenceMap?: Map<string, LivePresenceInfo>
): {
  friends: PublicUserSummary[];
  incomingRequests: FriendRequestRecord[];
  outgoingRequests: FriendRequestRecord[];
  dmThreads: DirectThreadSummary[];
  groups: GroupChatSummary[];
} {
  ensureSocialStore(state);
  const friendUids = state.friends![callerUid] || [];
  const friends = friendUids
    .map((uid) => state.profiles[uid])
    .filter((p): p is StoredProfile => Boolean(p))
    .map((p) => toPublicUserSummary(p, presenceMap))
    .sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));

  const incomingRequests = Object.values(state.friendRequests!)
    .filter((r) => r.toUid === callerUid && r.status === 'pending')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const outgoingRequests = Object.values(state.friendRequests!)
    .filter((r) => r.fromUid === callerUid && r.status === 'pending')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const dmThreads: DirectThreadSummary[] = Object.values(state.dmThreads!)
    .filter((t) => t.participantIds.includes(callerUid))
    .map((t) => {
      const otherUid = t.participantIds.find((id) => id !== callerUid) || t.participantIds[0];
      const otherProfile = state.profiles[otherUid];
      return {
        id: t.id,
        participantIds: t.participantIds,
        otherUser: otherProfile ? toPublicUserSummary(otherProfile, presenceMap) : fallbackPublicSummary(otherUid),
        lastMessage: t.messages.length > 0 ? t.messages[t.messages.length - 1] : null,
        unreadCount: t.unreadBy[callerUid] || 0,
        updatedAt: t.updatedAt,
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const groups: GroupChatSummary[] = Object.values(state.groups!)
    .filter((g) => g.memberIds.includes(callerUid))
    .map((g) => {
      const roomStillActive = Boolean(
        g.activeRoomId && state.rooms[g.activeRoomId] && state.rooms[g.activeRoomId].status === 'active'
      );
      return {
        id: g.id,
        name: g.name,
        ownerId: g.ownerId,
        memberIds: g.memberIds,
        members: g.memberIds.map((mid) =>
          state.profiles[mid] ? toPublicUserSummary(state.profiles[mid], presenceMap) : fallbackPublicSummary(mid)
        ),
        activeRoomId: roomStillActive ? g.activeRoomId : null,
        activeInviteCode: roomStillActive ? g.activeInviteCode : null,
        lastMessage: g.messages.length > 0 ? g.messages[g.messages.length - 1] : null,
        unreadCount: g.unreadBy[callerUid] || 0,
        createdAt: g.createdAt,
        updatedAt: g.updatedAt,
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return { friends, incomingRequests, outgoingRequests, dmThreads, groups };
}
