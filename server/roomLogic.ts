import crypto from 'node:crypto';
import type {
  RoomSummary,
  RoomParticipantState,
  ChatMessage,
  RoomBanRecord,
  RoomInvitationRecord,
  SoundboardClip,
  FriendRequestRecord,
  DirectMessageRecord,
  GroupMessageRecord,
} from '../src/types/callfoxy.ts';
import type { LanguageCode, RoomTheme, SoundCategory, UserStatus } from '../src/utils/validation.ts';
import { validateRoomInput, validateChatMessage, sanitizePlainText, BLUEPRINT_CONSTRAINTS } from '../src/utils/validation.ts';

export interface StoredProfile {
  uid: string;
  username: string;
  emailLower?: string;
  avatarUrl: string;
  bio: string;
  status: UserStatus;
  isGuest: boolean;
  soundboardMuted: boolean;
  soundboardVolume: number;
  preferredLanguage?: LanguageCode;
  preferredAudioInput?: string;
  preferredVideoInput?: string;
}

export interface StoredDmThread {
  id: string;
  participantIds: [string, string];
  messages: DirectMessageRecord[];
  unreadBy: Record<string, number>;
  updatedAt: string;
}

export interface StoredGroupChat {
  id: string;
  name: string;
  ownerId: string;
  memberIds: string[];
  activeRoomId?: string | null;
  activeInviteCode?: string | null;
  messages: GroupMessageRecord[];
  unreadBy: Record<string, number>;
  createdAt: string;
  updatedAt: string;
}

export interface StoredRoom extends RoomSummary {
  passcodeHash: string | null;
  inviteCode: string;
  invitations: RoomInvitationRecord[];
  bans: RoomBanRecord[];
  messages: ChatMessage[];
  admittedUids: string[];
}

export interface StoreState {
  rooms: Record<string, StoredRoom>;
  sounds: Record<string, SoundboardClip>;
  profiles: Record<string, StoredProfile>;
  usernames?: Record<string, string>;
  friendRequests?: Record<string, FriendRequestRecord>;
  friends?: Record<string, string[]>;
  dmThreads?: Record<string, StoredDmThread>;
  groups?: Record<string, StoredGroupChat>;
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscode(passcode: string, storedHash: string | null): boolean {
  if (!storedHash) return true;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(passcode, salt, 32);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

export function createInitialStoreState(): StoreState {
  const now = new Date().toISOString();
  const loungeId = 'room_foxy_lounge';
  const studioId = 'room_audio_lab';

  return {
    rooms: {
      [loungeId]: {
        id: loungeId,
        name: 'Foxy Lounge',
        description: 'Open voice & video hangout room for quick drop-in conversations.',
        isPublic: true,
        hasPasscode: false,
        passcodeHash: null,
        maxParticipants: 8,
        participantCount: 0,
        theme: 'ember',
        hostId: 'system_callfoxy',
        hostName: 'CallFoxy',
        allowScreenShare: true,
        allowSoundboard: true,
        status: 'active',
        inviteCode: 'LOUNGE01',
        invitations: [],
        bans: [],
        messages: [],
        admittedUids: [],
        createdAt: now,
        updatedAt: now,
      },
      [studioId]: {
        id: studioId,
        name: 'Design & Jam Studio',
        description: 'Screen sharing and creative collaboration space with soundboard enabled.',
        isPublic: true,
        hasPasscode: false,
        passcodeHash: null,
        maxParticipants: 6,
        participantCount: 0,
        theme: 'aurora',
        hostId: 'system_callfoxy',
        hostName: 'CallFoxy',
        allowScreenShare: true,
        allowSoundboard: true,
        status: 'active',
        inviteCode: 'STUDIO02',
        invitations: [],
        bans: [],
        messages: [],
        admittedUids: [],
        createdAt: now,
        updatedAt: now,
      },
    },
    sounds: {},
    profiles: {},
    usernames: {},
    friendRequests: {},
    friends: {},
    dmThreads: {},
    groups: {},
  };
}

export function toRoomSummary(room: StoredRoom, activeCount?: number): RoomSummary {
  return {
    id: room.id,
    name: room.name,
    description: room.description,
    isPublic: room.isPublic,
    hasPasscode: room.hasPasscode,
    maxParticipants: room.maxParticipants,
    participantCount: typeof activeCount === 'number' ? activeCount : room.participantCount,
    theme: room.theme,
    hostId: room.hostId,
    hostName: room.hostName,
    allowScreenShare: room.allowScreenShare,
    allowSoundboard: room.allowSoundboard,
    status: room.status,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}

export function listVisibleRooms(state: StoreState, callerUid: string, liveCounts: Map<string, number>): RoomSummary[] {
  return Object.values(state.rooms)
    .filter((room) => room.status === 'active' && (room.isPublic || room.hostId === callerUid || room.admittedUids.includes(callerUid)))
    .map((room) => toRoomSummary(room, liveCounts.get(room.id) ?? 0))
    .sort((a, b) => b.participantCount - a.participantCount || b.updatedAt.localeCompare(a.updatedAt));
}

export function createRoomRecord(
  state: StoreState,
  host: { uid: string; username: string },
  payload: {
    id?: string;
    name: unknown;
    description?: unknown;
    isPublic: unknown;
    passcode?: unknown;
    maxParticipants: unknown;
    theme: unknown;
    allowScreenShare: unknown;
    allowSoundboard: unknown;
  }
): { ok: true; room: StoredRoom } | { ok: false; error: string } {
  const validated = validateRoomInput(payload);
  if (!validated.ok) return validated;

  const id = payload.id && /^[a-zA-Z0-9_-]{4,64}$/.test(payload.id)
    ? payload.id
    : `room_${crypto.randomBytes(6).toString('hex')}`;

  if (state.rooms[id]) {
    return { ok: false, error: 'A room with this ID already exists.' };
  }

  const now = new Date().toISOString();
  const inviteCode = generateInviteCode();
  const hasPasscode = validated.data.passcode.length > 0;

  const room: StoredRoom = {
    id,
    name: validated.data.name,
    description: validated.data.description,
    isPublic: validated.data.isPublic,
    hasPasscode,
    passcodeHash: hasPasscode ? hashPasscode(validated.data.passcode) : null,
    maxParticipants: validated.data.maxParticipants,
    participantCount: 0,
    theme: validated.data.theme,
    hostId: host.uid,
    hostName: sanitizePlainText(host.username, BLUEPRINT_CONSTRAINTS.USERNAME_MAX_LEN) || 'Host',
    allowScreenShare: validated.data.allowScreenShare,
    allowSoundboard: validated.data.allowSoundboard,
    status: 'active',
    inviteCode,
    invitations: [
      {
        id: `inv_${crypto.randomBytes(4).toString('hex')}`,
        roomId: id,
        createdBy: host.uid,
        code: inviteCode,
        active: true,
        createdAt: now,
      },
    ],
    bans: [],
    messages: [],
    admittedUids: [host.uid],
    createdAt: now,
    updatedAt: now,
  };

  state.rooms[id] = room;
  return { ok: true, room };
}

export function verifyRoomJoinAccess(
  room: StoredRoom,
  callerUid: string,
  liveParticipantCount: number,
  options: { passcode?: string; inviteCode?: string }
): { ok: true } | { ok: false; status: number; error: string } {
  if (room.status !== 'active') {
    return { ok: false, status: 410, error: 'This room has been closed by the host.' };
  }
  if (room.bans.some((b) => b.uid === callerUid)) {
    return { ok: false, status: 403, error: 'You are banned from this room.' };
  }
  if (liveParticipantCount >= room.maxParticipants && !room.admittedUids.includes(callerUid)) {
    return { ok: false, status: 409, error: `Room is full (${liveParticipantCount}/${room.maxParticipants}).` };
  }
  if (liveParticipantCount >= room.maxParticipants) {
    return { ok: false, status: 409, error: `Room is at full capacity (${room.maxParticipants}).` };
  }

  const isHost = room.hostId === callerUid;
  const alreadyAdmitted = room.admittedUids.includes(callerUid);

  const normalizedInvite = typeof options.inviteCode === 'string' ? options.inviteCode.trim().toUpperCase() : '';
  const hasValidInvite =
    normalizedInvite.length > 0 &&
    (room.inviteCode === normalizedInvite ||
      room.invitations.some((inv) => inv.active && inv.code === normalizedInvite));

  if (!room.isPublic && !isHost && !alreadyAdmitted && !hasValidInvite) {
    return { ok: false, status: 403, error: 'A valid invitation code is required to join this private room.' };
  }

  if (room.hasPasscode && !isHost && !hasValidInvite) {
    const passcode = typeof options.passcode === 'string' ? options.passcode.trim() : '';
    if (!passcode || !verifyPasscode(passcode, room.passcodeHash)) {
      return { ok: false, status: 403, error: 'Incorrect room access code.' };
    }
  }

  if (!room.admittedUids.includes(callerUid)) {
    room.admittedUids.push(callerUid);
  }

  return { ok: true };
}

export function applyHostRoomUpdate(
  room: StoredRoom,
  callerUid: string,
  patch: {
    name?: unknown;
    description?: unknown;
    isPublic?: unknown;
    passcode?: unknown;
    clearPasscode?: boolean;
    maxParticipants?: unknown;
    theme?: unknown;
    allowScreenShare?: unknown;
    allowSoundboard?: unknown;
  },
  // Utilizadores que devem manter o acesso se o código/privacidade mudar (ex.: quem está agora na sala)
  keepAdmittedUids: string[] = []
): { ok: true; room: StoredRoom } | { ok: false; status: number; error: string } {
  if (room.hostId !== callerUid) {
    return { ok: false, status: 403, error: 'Only the room host can update room settings.' };
  }
  const wasPublic = room.isPublic;

  const next = validateRoomInput({
    name: patch.name !== undefined ? patch.name : room.name,
    description: patch.description !== undefined ? patch.description : room.description,
    isPublic: patch.isPublic !== undefined ? patch.isPublic : room.isPublic,
    passcode: patch.clearPasscode ? '' : (typeof patch.passcode === 'string' && patch.passcode.trim() ? patch.passcode : undefined),
    maxParticipants: patch.maxParticipants !== undefined ? patch.maxParticipants : room.maxParticipants,
    theme: patch.theme !== undefined ? patch.theme : room.theme,
    allowScreenShare: patch.allowScreenShare !== undefined ? patch.allowScreenShare : room.allowScreenShare,
    allowSoundboard: patch.allowSoundboard !== undefined ? patch.allowSoundboard : room.allowSoundboard,
  });

  if (!next.ok) {
    return { ok: false, status: 400, error: next.error };
  }

  room.name = next.data.name;
  room.description = next.data.description;
  room.isPublic = next.data.isPublic;
  room.maxParticipants = next.data.maxParticipants;
  room.theme = next.data.theme as RoomTheme;
  room.allowScreenShare = next.data.allowScreenShare;
  room.allowSoundboard = next.data.allowSoundboard;

  if (patch.clearPasscode) {
    room.hasPasscode = false;
    room.passcodeHash = null;
  } else if (typeof patch.passcode === 'string' && patch.passcode.trim().length > 0) {
    room.hasPasscode = true;
    room.passcodeHash = hashPasscode(patch.passcode.trim());
  }

  // Se o anfitrião mudou o código ou tornou a sala privada, quem entrou antes
  // não pode continuar a entrar sem o novo código (antes ficavam com acesso para sempre).
  const passcodeChanged = !patch.clearPasscode && typeof patch.passcode === 'string' && patch.passcode.trim().length > 0;
  const becamePrivate = wasPublic && !room.isPublic;
  if (passcodeChanged || becamePrivate) {
    room.admittedUids = Array.from(new Set([room.hostId, ...keepAdmittedUids]));
  }

  room.updatedAt = new Date().toISOString();
  return { ok: true, room };
}

export function banParticipantFromRoom(
  room: StoredRoom,
  callerUid: string,
  target: { uid: string; username: string; reason?: string }
): { ok: true; ban: RoomBanRecord } | { ok: false; status: number; error: string } {
  if (room.hostId !== callerUid) {
    return { ok: false, status: 403, error: 'Only the room host can ban participants.' };
  }
  if (target.uid === callerUid) {
    return { ok: false, status: 400, error: 'Host cannot ban themselves.' };
  }
  const existing = room.bans.find((b) => b.uid === target.uid);
  if (existing) {
    return { ok: true, ban: existing };
  }
  const ban: RoomBanRecord = {
    uid: target.uid,
    roomId: room.id,
    username: sanitizePlainText(target.username, BLUEPRINT_CONSTRAINTS.USERNAME_MAX_LEN) || 'User',
    bannedBy: callerUid,
    reason: sanitizePlainText(target.reason || 'Removed by host', BLUEPRINT_CONSTRAINTS.BAN_REASON_MAX_LEN),
    createdAt: new Date().toISOString(),
  };
  room.bans.push(ban);
  room.admittedUids = room.admittedUids.filter((id) => id !== target.uid);
  return { ok: true, ban };
}

export function unbanParticipantFromRoom(
  room: StoredRoom,
  callerUid: string,
  targetUid: string
): { ok: true } | { ok: false; status: number; error: string } {
  if (room.hostId !== callerUid) {
    return { ok: false, status: 403, error: 'Only the room host can unban participants.' };
  }
  room.bans = room.bans.filter((b) => b.uid !== targetUid);
  return { ok: true };
}

export function addRoomChatMessage(
  room: StoredRoom,
  sender: { uid: string; username: string; avatarUrl: string },
  contentRaw: unknown,
  type: 'chat' | 'system' = 'chat'
): { ok: true; message: ChatMessage } | { ok: false; error: string } {
  const validated = validateChatMessage(contentRaw);
  if (!validated.ok) return validated;

  const message: ChatMessage = {
    id: `msg_${crypto.randomBytes(6).toString('hex')}`,
    roomId: room.id,
    senderId: sender.uid,
    senderName: sanitizePlainText(sender.username, BLUEPRINT_CONSTRAINTS.USERNAME_MAX_LEN) || 'User',
    senderAvatar: sender.avatarUrl || '',
    type,
    content: validated.value,
    createdAt: new Date().toISOString(),
  };

  room.messages.push(message);
  if (room.messages.length > 200) {
    room.messages = room.messages.slice(-200);
  }
  return { ok: true, message };
}

export function validateAudioUploadBuffer(
  buffer: Buffer,
  mimeType: string
): { ok: true; ext: string; normalizedMime: string } | { ok: false; error: string } {
  if (buffer.length === 0) {
    return { ok: false, error: 'Uploaded audio file is empty.' };
  }
  if (buffer.length > BLUEPRINT_CONSTRAINTS.SOUND_MAX_BYTES) {
    return { ok: false, error: 'Audio file exceeds the 10 MB limit.' };
  }

  const head = buffer.subarray(0, 12);
  // MP3 (ID3 tag or MPEG frame sync)
  const isMp3 =
    (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) ||
    (head[0] === 0xff && (head[1] & 0xe0) === 0xe0);
  // WAV (RIFF....WAVE)
  const isWav =
    head.subarray(0, 4).toString('ascii') === 'RIFF' &&
    head.subarray(8, 12).toString('ascii') === 'WAVE';
  // OGG (OggS)
  const isOgg = head.subarray(0, 4).toString('ascii') === 'OggS';
  // WebM / Matroska (EBML 0x1A 0x45 0xDF 0xA3)
  const isWebm = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  // MP4/M4A (....ftyp)
  const isM4a = head.subarray(4, 8).toString('ascii') === 'ftyp';

  if (isMp3 && (mimeType.includes('mpeg') || mimeType.includes('mp3'))) {
    return { ok: true, ext: 'mp3', normalizedMime: 'audio/mpeg' };
  }
  if (isWav && mimeType.includes('wav')) {
    return { ok: true, ext: 'wav', normalizedMime: 'audio/wav' };
  }
  if (isOgg && mimeType.includes('ogg')) {
    return { ok: true, ext: 'ogg', normalizedMime: 'audio/ogg' };
  }
  if (isWebm && mimeType.includes('webm')) {
    return { ok: true, ext: 'webm', normalizedMime: 'audio/webm' };
  }
  if (isM4a && (mimeType.includes('mp4') || mimeType.includes('m4a') || mimeType.includes('aac'))) {
    return { ok: true, ext: 'm4a', normalizedMime: 'audio/mp4' };
  }

  // Also allow valid magic bytes even if browser reports generic audio mime
  if (isMp3) return { ok: true, ext: 'mp3', normalizedMime: 'audio/mpeg' };
  if (isWav) return { ok: true, ext: 'wav', normalizedMime: 'audio/wav' };
  if (isOgg) return { ok: true, ext: 'ogg', normalizedMime: 'audio/ogg' };
  if (isWebm) return { ok: true, ext: 'webm', normalizedMime: 'audio/webm' };
  if (isM4a) return { ok: true, ext: 'm4a', normalizedMime: 'audio/mp4' };

  return { ok: false, error: 'Unsupported or invalid audio file format. Upload MP3, WAV, OGG, WebM, or M4A.' };
}

export function validateImageUploadBuffer(
  buffer: Buffer
): { ok: true; ext: string; normalizedMime: string } | { ok: false; error: string } {
  if (buffer.length === 0) return { ok: false, error: 'Image file is empty.' };
  if (buffer.length > 1.5 * 1024 * 1024) return { ok: false, error: 'Avatar image must be under 1.5 MB.' };

  const head = buffer.subarray(0, 12);
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  const isWebp =
    head.subarray(0, 4).toString('ascii') === 'RIFF' &&
    head.subarray(8, 12).toString('ascii') === 'WEBP';

  if (isJpeg) return { ok: true, ext: 'jpg', normalizedMime: 'image/jpeg' };
  if (isPng) return { ok: true, ext: 'png', normalizedMime: 'image/png' };
  if (isWebp) return { ok: true, ext: 'webp', normalizedMime: 'image/webp' };

  return { ok: false, error: 'Unsupported avatar format. Upload JPG, PNG, or WebP.' };
}

export function sanitizeSoundMetadata(
  owner: { uid: string; username: string },
  input: { title: unknown; category: unknown; isShared: unknown; fileUrl: string; mimeType: string; sizeBytes: number }
): { ok: true; item: SoundboardClip } | { ok: false; error: string } {
  if (typeof input.title !== 'string') return { ok: false, error: 'Sound title is required.' };
  const title = sanitizePlainText(input.title, BLUEPRINT_CONSTRAINTS.SOUND_TITLE_MAX_LEN);
  if (title.length < BLUEPRINT_CONSTRAINTS.SOUND_TITLE_MIN_LEN) {
    return { ok: false, error: 'Sound title cannot be empty.' };
  }
  const categories: readonly SoundCategory[] = ['reactions', 'alerts', 'music', 'effects', 'custom'];
  const category = typeof input.category === 'string' && (categories as readonly string[]).includes(input.category)
    ? (input.category as SoundCategory)
    : 'custom';

  const item: SoundboardClip = {
    id: `snd_${crypto.randomBytes(6).toString('hex')}`,
    ownerId: owner.uid,
    ownerName: sanitizePlainText(owner.username, BLUEPRINT_CONSTRAINTS.USERNAME_MAX_LEN) || 'User',
    title,
    category,
    fileUrl: input.fileUrl,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    isShared: Boolean(input.isShared),
    createdAt: new Date().toISOString(),
  };
  return { ok: true, item };
}

export function mergeParticipantList(
  participantsMap: Map<string, RoomParticipantState>
): RoomParticipantState[] {
  return Array.from(participantsMap.values()).sort((a, b) => {
    if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
    return a.joinedAt.localeCompare(b.joinedAt);
  });
}
