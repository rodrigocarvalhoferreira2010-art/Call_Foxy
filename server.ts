import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { initializeApp as initializeAdminApp, getApps as getAdminApps, getApp as getAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';
import { isAllowedCorsOrigin, parseAllowedOriginsEnv } from './server/cors.ts';
import {
  createInitialStoreState,
  listVisibleRooms,
  createRoomRecord,
  verifyRoomJoinAccess,
  applyHostRoomUpdate,
  banParticipantFromRoom,
  unbanParticipantFromRoom,
  addRoomChatMessage,
  validateAudioUploadBuffer,
  validateImageUploadBuffer,
  sanitizeSoundMetadata,
  toRoomSummary,
  mergeParticipantList,
  generateInviteCode,
  type StoreState,
} from './server/roomLogic.ts';
import {
  ensureSocialStore,
  claimUniqueUsername,
  releaseUsernameClaim,
  searchUsersForSocial,
  sendFriendRequestRecord,
  respondFriendRequestRecord,
  removeFriendshipRecord,
  getOrCreateDmThreadRecord,
  addDmMessageRecord,
  markDmThreadRead,
  createPrivateGroupRecord,
  addGroupMemberRecord,
  removeGroupMemberRecord,
  addGroupMessageRecord,
  markGroupRead,
  launchGroupCallRecord,
  buildSocialOverviewForUser,
  type LivePresenceInfo,
} from './server/socialLogic.ts';
import {
  validateUsername,
  validateAvatarUrl,
  sanitizePlainText,
  isValidLanguageCode,
  BLUEPRINT_CONSTRAINTS,
  ALLOWED_STATUSES,
  ALLOWED_SOUND_CATEGORIES,
  isValidId,
} from './src/utils/validation.ts';
import type { RoomParticipantState, UserIdentity } from './src/types/callfoxy.ts';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'callfoxy-store.json');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const AUDIO_DIR = path.join(UPLOADS_DIR, 'audio');
const AVATARS_DIR = path.join(UPLOADS_DIR, 'avatars');

fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(AVATARS_DIR, { recursive: true });

// Ephemeral in-memory fallback if SESSION_SECRET env var is not configured
const GUEST_SIGNING_SECRET = process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
  ? process.env.SESSION_SECRET
  : crypto.randomBytes(32).toString('hex');

// Initialize Firebase Admin ONLY for verifyIdToken (requires no IAM)
let firebaseProjectId = '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (cfg?.projectId && cfg.projectId !== 'remixed-project-id') {
      firebaseProjectId = cfg.projectId;
    }
  }
} catch (err) {
  console.warn('Could not read firebase-applet-config.json:', err);
}

const adminApp = firebaseProjectId
  ? (getAdminApps().length ? getAdminApp() : initializeAdminApp({ projectId: firebaseProjectId }))
  : null;

// Load or initialize persistent store
function loadStore(): StoreState {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as StoreState;
      if (parsed && typeof parsed === 'object' && parsed.rooms && parsed.sounds && parsed.profiles) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Failed to load CallFoxy store, initializing fresh state:', err);
  }
  const initial = createInitialStoreState();
  saveStore(initial);
  return initial;
}

let saveScheduled = false;
function saveStore(state: StoreState): void {
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function scheduleSave(state: StoreState): void {
  if (saveScheduled) return;
  saveScheduled = true;
  setTimeout(() => {
    saveScheduled = false;
    try {
      saveStore(state);
    } catch (err) {
      console.error('Failed to persist store:', err);
    }
  }, 150);
}

const store: StoreState = loadStore();
ensureSocialStore(store);

// Live in-memory room participant presence & WebSocket registry
// roomId -> Map<uid, RoomParticipantState>
const liveRooms = new Map<string, Map<string, RoomParticipantState>>();

interface ClientSocket {
  ws: WebSocket;
  uid: string;
  username: string;
  avatarUrl: string;
  isGuest: boolean;
  roomId: string | null;
  alive: boolean;
}

const clientsByWs = new Map<WebSocket, ClientSocket>();
const socketsByUid = new Map<string, Set<ClientSocket>>();

// Som da soundboard a tocar em cada sala (para saber quem o pode parar)
const activeSoundByRoom = new Map<string, { soundId: string; uid: string }>();

// Quando alguém muda o nome/foto, atualizar quem já está nas salas
// (antes a foto nova só aparecia aos outros depois de sair e voltar a entrar)
function propagateProfileToLiveRooms(uid: string): void {
  const profile = store.profiles[uid];
  if (!profile) return;
  for (const client of socketsByUid.get(uid) ?? []) {
    client.username = profile.username;
    client.avatarUrl = profile.avatarUrl;
  }
  for (const [roomId, map] of liveRooms.entries()) {
    const participant = map.get(uid);
    if (participant) {
      participant.username = profile.username;
      participant.avatarUrl = profile.avatarUrl;
      broadcastToRoom(roomId, { type: 'room:participant-updated', participant });
    }
  }
}

function getLiveCountsMap(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [roomId, map] of liveRooms.entries()) {
    counts.set(roomId, map.size);
  }
  return counts;
}

function getLivePresenceMap(): Map<string, LivePresenceInfo> {
  const map = new Map<string, LivePresenceInfo>();
  for (const [uid, set] of socketsByUid.entries()) {
    if (set.size > 0) {
      let activeRoomId: string | null = null;
      for (const s of set) {
        if (s.roomId) {
          activeRoomId = s.roomId;
          break;
        }
      }
      map.set(uid, { online: true, activeRoomId });
    }
  }
  return map;
}

function sendToUserSockets(targetUid: string, event: Record<string, unknown>): void {
  const set = socketsByUid.get(targetUid);
  if (!set) return;
  for (const client of set) {
    sendJsonToSocket(client.ws, event);
  }
}

function notifyFriendsPresence(uid: string): void {
  ensureSocialStore(store);
  const friendUids = store.friends?.[uid] || [];
  if (friendUids.length === 0) return;
  const presence = getLivePresenceMap().get(uid);
  const profile = store.profiles[uid];
  const event = {
    type: 'social:presence',
    uid,
    online: Boolean(presence?.online),
    activeRoomId: presence?.activeRoomId ?? null,
    status: presence?.activeRoomId ? 'in-call' : profile?.status || 'online',
  };
  for (const friendUid of friendUids) {
    sendToUserSockets(friendUid, event);
  }
}

function getOrCreateProfile(caller: {
  uid: string;
  username: string;
  avatarUrl?: string;
  isGuest: boolean;
  email?: string;
}): UserIdentity {
  const existing = store.profiles[caller.uid];
  if (existing) {
    if (caller.email && !existing.emailLower) {
      existing.emailLower = caller.email.trim().toLowerCase();
      scheduleSave(store);
    }
    return {
      uid: existing.uid,
      username: existing.username,
      avatarUrl: existing.avatarUrl,
      bio: existing.bio,
      status: existing.status,
      isGuest: existing.isGuest,
      soundboardMuted: existing.soundboardMuted,
      soundboardVolume: existing.soundboardVolume,
      preferredLanguage: existing.preferredLanguage,
      preferredAudioInput: existing.preferredAudioInput,
      preferredVideoInput: existing.preferredVideoInput,
      email: caller.email,
    };
  }
  const claimed = claimUniqueUsername(store, caller.uid, caller.username || 'FoxyUser', {
    autoDisambiguate: true,
  });
  const uniqueName = claimed.ok ? claimed.username : `Foxy_${caller.uid.slice(-6)}`;
  const created = {
    uid: caller.uid,
    username: uniqueName,
    emailLower: caller.email ? caller.email.trim().toLowerCase() : undefined,
    avatarUrl: caller.avatarUrl || '/src/assets/images/avatar_fox_orange_1796410113166.jpg',
    bio: '',
    status: 'online' as const,
    isGuest: caller.isGuest,
    soundboardMuted: false,
    soundboardVolume: 0.8,
    preferredLanguage: 'en' as const,
  };
  store.profiles[caller.uid] = created;
  scheduleSave(store);
  return {
    uid: created.uid,
    username: created.username,
    avatarUrl: created.avatarUrl,
    bio: created.bio,
    status: created.status,
    isGuest: created.isGuest,
    soundboardMuted: created.soundboardMuted,
    soundboardVolume: created.soundboardVolume,
    preferredLanguage: created.preferredLanguage,
    email: caller.email,
  };
}

// Guest Token Sign / Verify
interface GuestTokenPayload {
  uid: string;
  username: string;
  exp: number;
}

function signGuestToken(payload: GuestTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', GUEST_SIGNING_SECRET).update(body).digest('base64url');
  return `cfx_g1.${body}.${sig}`;
}

function verifyGuestToken(token: string): GuestTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'cfx_g1') return null;
  const [, body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', GUEST_SIGNING_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as GuestTokenPayload;
    if (!parsed.uid || !parsed.username || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface AuthenticatedCaller {
  uid: string;
  username: string;
  email?: string;
  avatarUrl: string;
  isGuest: boolean;
}

async function verifyBearerToken(token: string): Promise<AuthenticatedCaller | null> {
  if (!token) return null;
  if (token.startsWith('cfx_g1.')) {
    const guest = verifyGuestToken(token);
    if (!guest) return null;
    const profile = store.profiles[guest.uid];
    return {
      uid: guest.uid,
      username: profile?.username || guest.username,
      avatarUrl: profile?.avatarUrl || '/src/assets/images/avatar_fox_violet_1796410114630.jpg',
      isGuest: true,
    };
  }
  if (!adminApp) return null;
  try {
    const decoded = await getAdminAuth(adminApp).verifyIdToken(token);
    const profile = store.profiles[decoded.uid];
    return {
      uid: decoded.uid,
      username: profile?.username || decoded.name || (decoded.email ? decoded.email.split('@')[0] : 'CallFoxyUser'),
      email: decoded.email,
      avatarUrl: profile?.avatarUrl || decoded.picture || '/src/assets/images/avatar_fox_orange_1796410113166.jpg',
      isGuest: false,
    };
  } catch {
    return null;
  }
}

interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

function getIceServers(): IceServerConfig[] {
  // Opção 1: lista completa em JSON (ex.: a que o Metered/Twilio/Cloudflare te dá)
  if (process.env.ICE_SERVERS_JSON) {
    try {
      const parsed = JSON.parse(process.env.ICE_SERVERS_JSON);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as IceServerConfig[];
    } catch (err) {
      console.warn('ICE_SERVERS_JSON inválido, a usar a configuração por defeito:', err);
    }
  }
  const servers: IceServerConfig[] = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];
  // Opção 2: um servidor TURN em variáveis separadas
  const turnUrls = (process.env.TURN_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (turnUrls.length > 0 && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    servers.push({
      urls: turnUrls,
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }
  return servers;
}

function sendJsonToSocket(ws: WebSocket, event: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(event));
  }
}

function broadcastToRoom(roomId: string, event: Record<string, unknown>, excludeUid?: string): void {
  for (const client of clientsByWs.values()) {
    if (client.roomId === roomId && (!excludeUid || client.uid !== excludeUid)) {
      sendJsonToSocket(client.ws, event);
    }
  }
}

function sendToUserInRoom(roomId: string, targetUid: string, event: Record<string, unknown>): void {
  for (const client of clientsByWs.values()) {
    if (client.roomId === roomId && client.uid === targetUid) {
      sendJsonToSocket(client.ws, event);
    }
  }
}

function removeClientFromRoom(client: ClientSocket, reason?: string): void {
  const roomId = client.roomId;
  if (!roomId) return;
  client.roomId = null;

  // Check if user still has another socket in the same room
  const userSockets = socketsByUid.get(client.uid);
  const stillInRoom = userSockets ? Array.from(userSockets).some((s) => s.roomId === roomId) : false;
  if (stillInRoom) return;

  const roomMap = liveRooms.get(roomId);
  if (roomMap && roomMap.has(client.uid)) {
    roomMap.delete(client.uid);
    if (roomMap.size === 0) {
      liveRooms.delete(roomId);
    }
    const storedRoom = store.rooms[roomId];
    if (storedRoom) {
      storedRoom.participantCount = roomMap ? roomMap.size : 0;
      storedRoom.updatedAt = new Date().toISOString();
      const sysMsg = addRoomChatMessage(
        storedRoom,
        { uid: 'system', username: 'System', avatarUrl: '' },
        reason ? `${client.username} ${reason}` : `${client.username} left the room.`,
        'system'
      );
      if (sysMsg.ok) {
        broadcastToRoom(roomId, { type: 'chat:message', message: sysMsg.message });
      }
      scheduleSave(store);
    }
    broadcastToRoom(roomId, {
      type: 'room:participant-left',
      roomId,
      uid: client.uid,
      participantCount: roomMap ? roomMap.size : 0,
    });
    notifyFriendsPresence(client.uid);
  }
}

async function startServer() {
  const app = express();
  const extraCorsOrigins = parseAllowedOriginsEnv(process.env.ALLOWED_ORIGINS);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isAllowedCorsOrigin(origin, extraCorsOrigins)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // 10 MB de áudio em base64 ≈ 13,4 MB de texto
  app.use(express.json({ limit: '15mb' }));

  // Auth middleware
  async function requireAuth(
    req: express.Request & { caller?: AuthenticatedCaller },
    res: express.Response,
    next: express.NextFunction
  ) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const caller = await verifyBearerToken(token);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    req.caller = caller;
    next();
  }

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Servidores ICE (STUN + TURN). Só com STUN, quem está em dados móveis ou em redes
  // de empresa/escola muitas vezes não consegue ligar-se ("Connecting peer..." para sempre).
  app.get('/api/ice-servers', requireAuth, (_req, res) => {
    res.json({ iceServers: getIceServers() });
  });

  // Guest Authentication
  app.post('/api/auth/guest', (req, res) => {
    const nameCheck = validateUsername(req.body?.username);
    if (!nameCheck.ok) {
      res.status(400).json({ error: nameCheck.error });
      return;
    }
    const uid = `guest_${crypto.randomBytes(8).toString('hex')}`;
    const claim = claimUniqueUsername(store, uid, nameCheck.value, { autoDisambiguate: false });
    if (!claim.ok) {
      res.status(claim.status).json({ error: claim.error });
      return;
    }
    const avatarUrl =
      typeof req.body?.avatarUrl === 'string' && validateAvatarUrl(req.body.avatarUrl).ok && req.body.avatarUrl.trim()
        ? req.body.avatarUrl.trim()
        : '/src/assets/images/avatar_fox_violet_1796410114630.jpg';

    const profile = getOrCreateProfile({
      uid,
      username: claim.username,
      avatarUrl,
      isGuest: true,
    });

    const token = signGuestToken({
      uid,
      username: profile.username,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
    });

    res.json({ token, profile });
  });

  // Upgrade Guest to Registered Firebase User
  app.post('/api/auth/upgrade', async (req, res) => {
    const header = req.headers.authorization || '';
    const firebaseToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const guestToken = typeof req.body?.guestToken === 'string' ? req.body.guestToken.trim() : '';

    const firebaseCaller = await verifyBearerToken(firebaseToken);
    if (!firebaseCaller || firebaseCaller.isGuest) {
      res.status(401).json({ error: 'Valid registered Firebase account token is required.' });
      return;
    }

    const guestPayload = verifyGuestToken(guestToken);
    if (!guestPayload) {
      res.status(400).json({ error: 'Guest session token is missing or expired.' });
      return;
    }

    const guestProfile = store.profiles[guestPayload.uid];
    const targetProfile = getOrCreateProfile(firebaseCaller);

    if (guestProfile) {
      releaseUsernameClaim(store, guestPayload.uid);
      const claimed = claimUniqueUsername(store, firebaseCaller.uid, guestProfile.username || targetProfile.username, {
        autoDisambiguate: true,
      });
      targetProfile.username = claimed.ok ? claimed.username : targetProfile.username;
      targetProfile.bio = guestProfile.bio || targetProfile.bio;
      targetProfile.avatarUrl = guestProfile.avatarUrl || targetProfile.avatarUrl;
      targetProfile.soundboardMuted = guestProfile.soundboardMuted;
      targetProfile.soundboardVolume = guestProfile.soundboardVolume;
      targetProfile.preferredLanguage = guestProfile.preferredLanguage || targetProfile.preferredLanguage;
      targetProfile.isGuest = false;
      store.profiles[firebaseCaller.uid] = {
        uid: targetProfile.uid,
        username: targetProfile.username,
        emailLower: firebaseCaller.email ? firebaseCaller.email.trim().toLowerCase() : undefined,
        avatarUrl: targetProfile.avatarUrl,
        bio: targetProfile.bio,
        status: targetProfile.status,
        isGuest: false,
        soundboardMuted: targetProfile.soundboardMuted,
        soundboardVolume: targetProfile.soundboardVolume,
        preferredLanguage: targetProfile.preferredLanguage,
      };
      delete store.profiles[guestPayload.uid];
    }

    // Migrate room host ownership, admissions, and soundboard items
    for (const room of Object.values(store.rooms)) {
      if (room.hostId === guestPayload.uid) {
        room.hostId = firebaseCaller.uid;
        room.hostName = targetProfile.username;
      }
      room.admittedUids = room.admittedUids.map((id) => (id === guestPayload.uid ? firebaseCaller.uid : id));
    }
    for (const snd of Object.values(store.sounds)) {
      if (snd.ownerId === guestPayload.uid) {
        snd.ownerId = firebaseCaller.uid;
        snd.ownerName = targetProfile.username;
      }
    }

    scheduleSave(store);
    res.json({ profile: targetProfile });
  });

  // Profile Read & Update
  app.get('/api/profiles/me', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const profile = getOrCreateProfile(caller);
    res.json({ profile });
  });

  app.put('/api/profiles/me', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const profile = getOrCreateProfile(caller);
    const body = req.body || {};

    if (body.username !== undefined) {
      const claim = claimUniqueUsername(store, caller.uid, body.username, { autoDisambiguate: false });
      if (!claim.ok) {
        res.status(claim.status).json({ error: claim.error });
        return;
      }
      profile.username = claim.username;
    }

    if (body.bio !== undefined) {
      if (typeof body.bio !== 'string') {
        res.status(400).json({ error: 'Bio must be text.' });
        return;
      }
      profile.bio = sanitizePlainText(body.bio, BLUEPRINT_CONSTRAINTS.BIO_MAX_LEN);
    }

    if (body.status !== undefined) {
      if (typeof body.status !== 'string' || !(ALLOWED_STATUSES as readonly string[]).includes(body.status)) {
        res.status(400).json({ error: 'Invalid status value.' });
        return;
      }
      profile.status = body.status as UserIdentity['status'];
    }

    if (body.avatarUrl !== undefined) {
      const avatarCheck = validateAvatarUrl(body.avatarUrl);
      if (!avatarCheck.ok) {
        res.status(400).json({ error: avatarCheck.error });
        return;
      }
      if (avatarCheck.value) {
        profile.avatarUrl = avatarCheck.value;
      }
    }

    if (typeof body.soundboardMuted === 'boolean') {
      profile.soundboardMuted = body.soundboardMuted;
    }
    if (typeof body.soundboardVolume === 'number' && body.soundboardVolume >= 0 && body.soundboardVolume <= 1) {
      profile.soundboardVolume = body.soundboardVolume;
    }
    if (body.preferredLanguage !== undefined) {
      if (!isValidLanguageCode(body.preferredLanguage)) {
        res.status(400).json({ error: 'Unsupported language code.' });
        return;
      }
      profile.preferredLanguage = body.preferredLanguage;
    }
    if (typeof body.preferredAudioInput === 'string') {
      profile.preferredAudioInput = sanitizePlainText(body.preferredAudioInput, 128);
    }
    if (typeof body.preferredVideoInput === 'string') {
      profile.preferredVideoInput = sanitizePlainText(body.preferredVideoInput, 128);
    }

    const existingStored = store.profiles[caller.uid];
    store.profiles[caller.uid] = {
      uid: profile.uid,
      username: profile.username,
      emailLower: existingStored?.emailLower || (caller.email ? caller.email.trim().toLowerCase() : undefined),
      avatarUrl: profile.avatarUrl,
      bio: profile.bio,
      status: profile.status,
      isGuest: caller.isGuest,
      soundboardMuted: profile.soundboardMuted,
      soundboardVolume: profile.soundboardVolume,
      preferredLanguage: profile.preferredLanguage,
      preferredAudioInput: profile.preferredAudioInput,
      preferredVideoInput: profile.preferredVideoInput,
    };
    scheduleSave(store);
    if (body.username !== undefined || body.avatarUrl !== undefined) {
      propagateProfileToLiveRooms(caller.uid);
    }
    if (body.status !== undefined || body.username !== undefined) {
      notifyFriendsPresence(caller.uid);
    }
    res.json({ profile });
  });

  // Avatar Upload
  app.post('/api/uploads/avatar', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const dataBase64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';
    if (!dataBase64 || dataBase64.length > 2.5 * 1024 * 1024) {
      res.status(400).json({ error: 'Invalid or oversized avatar payload (max 1.5 MB).' });
      return;
    }
    const cleanBase64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
    const buffer = Buffer.from(cleanBase64, 'base64');
    const verified = validateImageUploadBuffer(buffer);
    if (!verified.ok) {
      res.status(400).json({ error: verified.error });
      return;
    }

    const filename = `${crypto.randomUUID()}.${verified.ext}`;
    const dest = path.resolve(AVATARS_DIR, filename);
    if (!dest.startsWith(AVATARS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }
    fs.writeFileSync(dest, buffer);

    const avatarUrl = `/api/uploads/avatars/${filename}`;
    const profile = getOrCreateProfile(caller);
    profile.avatarUrl = avatarUrl;
    store.profiles[caller.uid] = {
      uid: profile.uid,
      username: profile.username,
      avatarUrl,
      bio: profile.bio,
      status: profile.status,
      isGuest: caller.isGuest,
      soundboardMuted: profile.soundboardMuted,
      soundboardVolume: profile.soundboardVolume,
    };
    scheduleSave(store);
    propagateProfileToLiveRooms(caller.uid);
    res.json({ avatarUrl, profile });
  });

  // Safe Uploaded Media Serving (audio + avatars)
  app.get('/api/uploads/:kind/:filename', (req, res) => {
    const { kind, filename } = req.params;
    if (!/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]{2,5}$/.test(filename)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const baseDir = kind === 'audio' ? AUDIO_DIR : kind === 'avatars' ? AVATARS_DIR : null;
    if (!baseDir) {
      res.status(404).json({ error: 'Not found.' });
      return;
    }
    const resolved = path.resolve(baseDir, filename);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(resolved);
  });

  // List Visible Rooms (Public + caller's own/admitted private rooms)
  app.get('/api/rooms', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const rooms = listVisibleRooms(store, caller.uid, getLiveCountsMap());
    res.json({ rooms });
  });

  // Create Room
  app.post('/api/rooms', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const profile = getOrCreateProfile(caller);
    const created = createRoomRecord(
      store,
      { uid: caller.uid, username: profile.username },
      req.body || {}
    );
    if (!created.ok) {
      res.status(400).json({ error: created.error });
      return;
    }
    scheduleSave(store);
    res.status(201).json({
      room: toRoomSummary(created.room, 0),
      inviteCode: created.room.inviteCode,
      invitations: created.room.invitations,
    });
  });

  // Join Room (validates private invite code or passcode on server)
  app.post('/api/rooms/join', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const { roomId, passcode, inviteCode } = req.body || {};

    let targetRoom = typeof roomId === 'string' && isValidId(roomId) ? store.rooms[roomId] : undefined;
    if (!targetRoom && typeof inviteCode === 'string' && inviteCode.trim()) {
      const normalized = inviteCode.trim().toUpperCase();
      targetRoom = Object.values(store.rooms).find(
        (r) =>
          r.status === 'active' &&
          (r.inviteCode === normalized || r.invitations.some((inv) => inv.active && inv.code === normalized))
      );
    }

    if (!targetRoom) {
      res.status(404).json({ error: 'Room or invitation code not found.' });
      return;
    }

    const liveMap = liveRooms.get(targetRoom.id);
    const liveCount = liveMap ? liveMap.size : 0;
    // Quem já está na sala (ex.: atualizou a página) não conta para a lotação,
    // senão numa sala cheia nem o próprio anfitrião conseguia voltar a entrar.
    const callerAlreadyLive = liveMap?.has(caller.uid) ?? false;
    const access = verifyRoomJoinAccess(targetRoom, caller.uid, liveCount - (callerAlreadyLive ? 1 : 0), {
      passcode,
      inviteCode,
    });
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    scheduleSave(store);
    const isHost = targetRoom.hostId === caller.uid;
    res.json({
      room: toRoomSummary(targetRoom, liveCount),
      participants: liveMap ? mergeParticipantList(liveMap) : [],
      messages: targetRoom.messages,
      inviteCode: isHost ? targetRoom.inviteCode : undefined,
      invitations: isHost ? targetRoom.invitations : undefined,
      bans: isHost ? targetRoom.bans : undefined,
    });
  });

  // Get Room Details (strict access check)
  app.get('/api/rooms/:roomId', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const roomId = String(req.params.roomId || '');
    if (!isValidId(roomId) || !store.rooms[roomId]) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const room = store.rooms[roomId];
    const isHost = room.hostId === caller.uid;
    if (room.bans.some((b) => b.uid === caller.uid)) {
      res.status(403).json({ error: 'You are banned from this room.' });
      return;
    }
    if ((!room.isPublic || room.hasPasscode) && !isHost && !room.admittedUids.includes(caller.uid)) {
      res.status(403).json({ error: 'Access denied. Validate room access first.' });
      return;
    }
    const liveMap = liveRooms.get(roomId);
    res.json({
      room: toRoomSummary(room, liveMap ? liveMap.size : 0),
      participants: liveMap ? mergeParticipantList(liveMap) : [],
      messages: room.messages,
      inviteCode: isHost ? room.inviteCode : undefined,
      invitations: isHost ? room.invitations : undefined,
      bans: isHost ? room.bans : undefined,
    });
  });

  // Host Update Room Settings & Permissions
  app.patch('/api/rooms/:roomId', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const roomId = String(req.params.roomId || '');
    const room = isValidId(roomId) ? store.rooms[roomId] : undefined;
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const liveUids = Array.from(liveRooms.get(roomId)?.keys() ?? []);
    const result = applyHostRoomUpdate(room, caller.uid, req.body || {}, liveUids);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    const liveCount = liveRooms.get(roomId)?.size ?? 0;
    const summary = toRoomSummary(result.room, liveCount);
    broadcastToRoom(roomId, { type: 'room:updated', room: summary });
    res.json({ room: summary });
  });

  // Host Delete Room
  app.delete('/api/rooms/:roomId', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const roomId = String(req.params.roomId || '');
    const room = isValidId(roomId) ? store.rooms[roomId] : undefined;
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (room.hostId !== caller.uid) {
      res.status(403).json({ error: 'Only the room host can delete this room.' });
      return;
    }
    room.status = 'closed';
    room.updatedAt = new Date().toISOString();
    broadcastToRoom(roomId, { type: 'room:closed', roomId, reason: 'Room deleted by host.' });
    for (const client of clientsByWs.values()) {
      if (client.roomId === roomId) {
        client.roomId = null;
      }
    }
    liveRooms.delete(roomId);
    delete store.rooms[roomId];
    scheduleSave(store);
    res.json({ ok: true });
  });

  // Host Invitations Management
  app.post('/api/rooms/:roomId/invitations', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const roomId = String(req.params.roomId || '');
    const room = isValidId(roomId) ? store.rooms[roomId] : undefined;
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (room.hostId !== caller.uid) {
      res.status(403).json({ error: 'Only the room host can create invitation codes.' });
      return;
    }
    const invitation = {
      id: `inv_${crypto.randomBytes(4).toString('hex')}`,
      roomId,
      createdBy: caller.uid,
      code: generateInviteCode(),
      active: true,
      createdAt: new Date().toISOString(),
    };
    room.invitations.unshift(invitation);
    if (room.invitations.length > 20) room.invitations = room.invitations.slice(0, 20);
    scheduleSave(store);
    res.status(201).json({ invitation, invitations: room.invitations });
  });

  app.delete('/api/rooms/:roomId/invitations/:inviteId', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const roomId = String(req.params.roomId || '');
    const inviteId = String(req.params.inviteId || '');
    const room = isValidId(roomId) ? store.rooms[roomId] : undefined;
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (room.hostId !== caller.uid) {
      res.status(403).json({ error: 'Only the room host can revoke invitation codes.' });
      return;
    }
    if (!isValidId(inviteId)) {
      res.status(400).json({ error: 'Invalid invitation identifier.' });
      return;
    }
    room.invitations = room.invitations.filter((inv) => inv.id !== inviteId);
    scheduleSave(store);
    res.json({ invitations: room.invitations });
  });

  // Host Kick Participant
  app.post('/api/rooms/:roomId/kick', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const roomId = String(req.params.roomId || '');
    const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid : '';
    const room = isValidId(roomId) ? store.rooms[roomId] : undefined;
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (room.hostId !== caller.uid) {
      res.status(403).json({ error: 'Only the room host can kick participants.' });
      return;
    }
    if (!isValidId(targetUid) || targetUid === caller.uid) {
      res.status(400).json({ error: 'Invalid target participant.' });
      return;
    }
    room.admittedUids = room.admittedUids.filter((id) => id !== targetUid);
    sendToUserInRoom(roomId, targetUid, {
      type: 'room:kicked',
      roomId,
      reason: 'You were removed from the room by the host.',
    });
    for (const client of clientsByWs.values()) {
      if (client.roomId === roomId && client.uid === targetUid) {
        removeClientFromRoom(client, 'was removed by the host.');
      }
    }
    scheduleSave(store);
    res.json({ ok: true });
  });

  // Host Ban / Unban Participant
  app.post('/api/rooms/:roomId/ban', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const roomId = String(req.params.roomId || '');
    const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid : '';
    const targetName = typeof req.body?.username === 'string' ? req.body.username : 'User';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Banned by host';
    const room = isValidId(roomId) ? store.rooms[roomId] : undefined;
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (!isValidId(targetUid)) {
      res.status(400).json({ error: 'Invalid target participant.' });
      return;
    }
    const result = banParticipantFromRoom(room, caller.uid, { uid: targetUid, username: targetName, reason });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    sendToUserInRoom(roomId, targetUid, {
      type: 'room:banned',
      roomId,
      reason: result.ban.reason,
    });
    for (const client of clientsByWs.values()) {
      if (client.roomId === roomId && client.uid === targetUid) {
        removeClientFromRoom(client, 'was banned by the host.');
      }
    }
    scheduleSave(store);
    res.json({ ban: result.ban, bans: room.bans });
  });

  app.delete('/api/rooms/:roomId/bans/:targetUid', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const roomId = String(req.params.roomId || '');
    const targetUid = String(req.params.targetUid || '');
    const room = isValidId(roomId) ? store.rooms[roomId] : undefined;
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (!isValidId(targetUid)) {
      res.status(400).json({ error: 'Invalid target participant.' });
      return;
    }
    const result = unbanParticipantFromRoom(room, caller.uid, targetUid);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    res.json({ bans: room.bans });
  });

  // Host Force Mute / Disable Camera
  app.post('/api/rooms/:roomId/moderate-media', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const roomId = String(req.params.roomId || '');
    const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid : '';
    const action = req.body?.action;
    const room = isValidId(roomId) ? store.rooms[roomId] : undefined;
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (room.hostId !== caller.uid) {
      res.status(403).json({ error: 'Only the room host can moderate participant media.' });
      return;
    }
    if (!isValidId(targetUid)) {
      res.status(400).json({ error: 'Invalid target participant.' });
      return;
    }
    if (action !== 'mute' && action !== 'disable-cam') {
      res.status(400).json({ error: 'Unsupported moderation action.' });
      return;
    }
    const roomMap = liveRooms.get(roomId);
    const participant = roomMap?.get(targetUid);
    if (!participant) {
      res.status(404).json({ error: 'Participant is not active in this room.' });
      return;
    }
    if (action === 'mute') participant.micMuted = true;
    if (action === 'disable-cam') participant.camEnabled = false;

    sendToUserInRoom(roomId, targetUid, {
      type: 'mod:force-media',
      roomId,
      action,
      by: caller.username,
    });
    broadcastToRoom(roomId, {
      type: 'room:participant-updated',
      participant,
    });
    res.json({ participant });
  });

  // Soundboard Endpoints
  app.get('/api/soundboard', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const sounds = Object.values(store.sounds)
      .filter((s) => s.ownerId === caller.uid || s.isShared)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ sounds });
  });

  app.post('/api/soundboard', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const profile = getOrCreateProfile(caller);
    const { title, category, isShared, mimeType, dataBase64 } = req.body || {};
    if (typeof dataBase64 !== 'string' || !dataBase64 || dataBase64.length > 14 * 1024 * 1024) {
      res.status(400).json({ error: 'Audio payload missing or exceeds 10 MB limit.' });
      return;
    }
    const cleanBase64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
    const buffer = Buffer.from(cleanBase64, 'base64');
    const audioCheck = validateAudioUploadBuffer(buffer, typeof mimeType === 'string' ? mimeType : '');
    if (!audioCheck.ok) {
      res.status(400).json({ error: audioCheck.error });
      return;
    }

    const filename = `${crypto.randomUUID()}.${audioCheck.ext}`;
    const dest = path.resolve(AUDIO_DIR, filename);
    if (!dest.startsWith(AUDIO_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }
    fs.writeFileSync(dest, buffer);

    const fileUrl = `/api/uploads/audio/${filename}`;
    const meta = sanitizeSoundMetadata(
      { uid: caller.uid, username: profile.username },
      {
        title,
        category,
        isShared,
        fileUrl,
        mimeType: audioCheck.normalizedMime,
        sizeBytes: buffer.length,
      }
    );

    if (!meta.ok) {
      fs.unlinkSync(dest);
      res.status(400).json({ error: meta.error });
      return;
    }

    store.sounds[meta.item.id] = meta.item;
    scheduleSave(store);
    res.status(201).json({ sound: meta.item });
  });

  app.patch('/api/soundboard/:soundId', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const soundId = String(req.params.soundId || '');
    const sound = isValidId(soundId) ? store.sounds[soundId] : undefined;
    if (!sound) {
      res.status(404).json({ error: 'Sound not found.' });
      return;
    }
    if (sound.ownerId !== caller.uid) {
      res.status(403).json({ error: 'Only the sound owner can update this clip.' });
      return;
    }
    if (typeof req.body?.isShared === 'boolean') sound.isShared = req.body.isShared;
    if (typeof req.body?.title === 'string') {
      const cleaned = sanitizePlainText(req.body.title, BLUEPRINT_CONSTRAINTS.SOUND_TITLE_MAX_LEN);
      if (cleaned.length >= 1) sound.title = cleaned;
    }
    if (typeof req.body?.category === 'string' && (ALLOWED_SOUND_CATEGORIES as readonly string[]).includes(req.body.category)) {
      sound.category = req.body.category as typeof sound.category;
    }
    scheduleSave(store);
    res.json({ sound });
  });

  app.delete('/api/soundboard/:soundId', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const soundId = String(req.params.soundId || '');
    const sound = isValidId(soundId) ? store.sounds[soundId] : undefined;
    if (!sound) {
      res.status(404).json({ error: 'Sound not found.' });
      return;
    }
    if (sound.ownerId !== caller.uid) {
      res.status(403).json({ error: 'Only the sound owner can remove this clip.' });
      return;
    }
    const filename = path.basename(sound.fileUrl);
    const resolved = path.resolve(AUDIO_DIR, filename);
    if (resolved.startsWith(AUDIO_DIR + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
      } catch {
        // Ignore cleanup failure
      }
    }
    delete store.sounds[soundId];
    scheduleSave(store);
    res.json({ ok: true });
  });

  // Social Overview (Friends, Requests, DMs, Private Groups)
  app.get('/api/social/overview', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    getOrCreateProfile(caller);
    const overview = buildSocialOverviewForUser(store, caller.uid, getLivePresenceMap());
    res.json(overview);
  });

  app.get('/api/social/search', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const users = searchUsersForSocial(store, caller.uid, q, getLivePresenceMap());
    res.json({ users });
  });

  app.post('/api/social/friends/request', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    getOrCreateProfile(caller);
    const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid : '';
    if (!isValidId(targetUid)) {
      res.status(400).json({ error: 'Invalid target user identifier.' });
      return;
    }
    const result = sendFriendRequestRecord(store, caller.uid, targetUid);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    sendToUserSockets(targetUid, { type: 'social:updated', kind: 'friend-request', request: result.request });
    sendToUserSockets(caller.uid, { type: 'social:updated', kind: 'friend-request', request: result.request });
    res.status(201).json({ request: result.request, autoAccepted: result.autoAccepted });
  });

  app.post('/api/social/friends/respond', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const requestId = typeof req.body?.requestId === 'string' ? req.body.requestId : '';
    const action = req.body?.action;
    if (!isValidId(requestId) || (action !== 'accept' && action !== 'decline')) {
      res.status(400).json({ error: 'Invalid friend request response payload.' });
      return;
    }
    const result = respondFriendRequestRecord(store, caller.uid, requestId, action);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    sendToUserSockets(result.request.fromUid, { type: 'social:updated', kind: 'friend-response', request: result.request });
    sendToUserSockets(result.request.toUid, { type: 'social:updated', kind: 'friend-response', request: result.request });
    res.json({ request: result.request });
  });

  app.delete('/api/social/friends/:friendUid', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const friendUid = String(req.params.friendUid || '');
    if (!isValidId(friendUid)) {
      res.status(400).json({ error: 'Invalid friend identifier.' });
      return;
    }
    removeFriendshipRecord(store, caller.uid, friendUid);
    scheduleSave(store);
    sendToUserSockets(friendUid, { type: 'social:updated', kind: 'friend-removed' });
    sendToUserSockets(caller.uid, { type: 'social:updated', kind: 'friend-removed' });
    res.json({ ok: true });
  });

  app.post('/api/social/dm/thread', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    getOrCreateProfile(caller);
    const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid : '';
    if (!isValidId(targetUid)) {
      res.status(400).json({ error: 'Invalid target user identifier.' });
      return;
    }
    const result = getOrCreateDmThreadRecord(store, caller.uid, targetUid);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    const overview = buildSocialOverviewForUser(store, caller.uid, getLivePresenceMap());
    const thread = overview.dmThreads.find((t) => t.id === result.thread.id);
    res.json({ thread, messages: result.thread.messages });
  });

  app.get('/api/social/dm/:threadId/messages', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const threadId = String(req.params.threadId || '');
    const thread = isValidId(threadId) ? store.dmThreads?.[threadId] : undefined;
    if (!thread || !thread.participantIds.includes(caller.uid)) {
      res.status(404).json({ error: 'Direct message thread not found.' });
      return;
    }
    markDmThreadRead(store, threadId, caller.uid);
    scheduleSave(store);
    res.json({ messages: thread.messages });
  });

  app.post('/api/social/dm/:threadId/messages', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const threadId = String(req.params.threadId || '');
    if (!isValidId(threadId)) {
      res.status(400).json({ error: 'Invalid thread identifier.' });
      return;
    }
    const result = addDmMessageRecord(store, threadId, caller.uid, req.body?.content);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    for (const pid of result.thread.participantIds) {
      sendToUserSockets(pid, {
        type: 'social:dm-message',
        threadId,
        message: result.message,
      });
    }
    res.status(201).json({ message: result.message });
  });

  app.post('/api/social/dm/:threadId/read', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const threadId = String(req.params.threadId || '');
    if (!isValidId(threadId)) {
      res.status(400).json({ error: 'Invalid thread identifier.' });
      return;
    }
    markDmThreadRead(store, threadId, caller.uid);
    scheduleSave(store);
    res.json({ ok: true });
  });

  app.post('/api/social/groups', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    getOrCreateProfile(caller);
    const result = createPrivateGroupRecord(store, caller.uid, req.body?.name, req.body?.memberIds);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    for (const mid of result.group.memberIds) {
      sendToUserSockets(mid, { type: 'social:updated', kind: 'group-created', groupId: result.group.id });
    }
    const overview = buildSocialOverviewForUser(store, caller.uid, getLivePresenceMap());
    const group = overview.groups.find((g) => g.id === result.group.id);
    res.status(201).json({ group, messages: result.group.messages });
  });

  app.post('/api/social/groups/:groupId/members', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const groupId = String(req.params.groupId || '');
    const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid : '';
    if (!isValidId(groupId) || !isValidId(targetUid)) {
      res.status(400).json({ error: 'Invalid group or user identifier.' });
      return;
    }
    const result = addGroupMemberRecord(store, groupId, caller.uid, targetUid);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    for (const mid of result.group.memberIds) {
      sendToUserSockets(mid, {
        type: 'social:group-message',
        groupId,
        message: result.systemMessage,
        refresh: true,
      });
    }
    const overview = buildSocialOverviewForUser(store, caller.uid, getLivePresenceMap());
    const group = overview.groups.find((g) => g.id === groupId);
    res.json({ group });
  });

  app.delete('/api/social/groups/:groupId/members/:targetUid', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const groupId = String(req.params.groupId || '');
    const targetUid = String(req.params.targetUid || '');
    if (!isValidId(groupId) || !isValidId(targetUid)) {
      res.status(400).json({ error: 'Invalid group or user identifier.' });
      return;
    }
    const prevMembers = store.groups?.[groupId]?.memberIds ? [...store.groups[groupId].memberIds] : [];
    const result = removeGroupMemberRecord(store, groupId, caller.uid, targetUid);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    for (const mid of prevMembers) {
      sendToUserSockets(mid, { type: 'social:updated', kind: 'group-member-removed', groupId });
    }
    res.json({ ok: true, deleted: result.deleted });
  });

  app.get('/api/social/groups/:groupId/messages', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const groupId = String(req.params.groupId || '');
    const group = isValidId(groupId) ? store.groups?.[groupId] : undefined;
    if (!group || !group.memberIds.includes(caller.uid)) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    markGroupRead(store, groupId, caller.uid);
    scheduleSave(store);
    res.json({ messages: group.messages });
  });

  app.post('/api/social/groups/:groupId/messages', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const groupId = String(req.params.groupId || '');
    if (!isValidId(groupId)) {
      res.status(400).json({ error: 'Invalid group identifier.' });
      return;
    }
    const result = addGroupMessageRecord(store, groupId, caller.uid, req.body?.content);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    for (const mid of result.group.memberIds) {
      sendToUserSockets(mid, {
        type: 'social:group-message',
        groupId,
        groupName: result.group.name,
        message: result.message,
      });
    }
    res.status(201).json({ message: result.message });
  });

  app.post('/api/social/groups/:groupId/read', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const groupId = String(req.params.groupId || '');
    if (!isValidId(groupId)) {
      res.status(400).json({ error: 'Invalid group identifier.' });
      return;
    }
    markGroupRead(store, groupId, caller.uid);
    scheduleSave(store);
    res.json({ ok: true });
  });

  app.post('/api/social/groups/:groupId/call', requireAuth, (req: express.Request & { caller?: AuthenticatedCaller }, res) => {
    const caller = req.caller!;
    const groupId = String(req.params.groupId || '');
    if (!isValidId(groupId)) {
      res.status(400).json({ error: 'Invalid group identifier.' });
      return;
    }
    const result = launchGroupCallRecord(store, groupId, caller.uid);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    scheduleSave(store);
    const roomSummary = toRoomSummary(result.room, liveRooms.get(result.room.id)?.size ?? 0);
    for (const mid of result.group.memberIds) {
      sendToUserSockets(mid, {
        type: 'social:group-call',
        groupId,
        groupName: result.group.name,
        roomId: result.room.id,
        inviteCode: result.inviteCode,
        startedBy: caller.username,
        startedByUid: caller.uid,
        message: result.message,
      });
    }
    res.status(201).json({
      room: roomSummary,
      inviteCode: result.inviteCode,
      message: result.message,
    });
  });

  const server = http.createServer(app);

  // Vite dev middleware or static dist
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.all('/api/*', (_req, res) => {
      res.status(404).json({ error: 'API endpoint not found.' });
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // WebSocket Signaling & Real-Time Room Server
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (process.env.NODE_ENV === 'production') {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let session: ClientSocket | null = null;

    // Sem este handler, um erro num único socket (frame inválido, ligação cortada a meio)
    // é um evento 'error' sem ouvinte e DERRUBA o servidor inteiro para todos.
    ws.on('error', (err) => {
      console.warn('WebSocket client error:', err.message);
    });

    ws.on('pong', () => {
      if (session) session.alive = true;
    });

    ws.on('message', (raw) => {
      handleMessage(raw).catch((err) => {
        console.error('Erro ao processar mensagem WebSocket:', err);
      });
    });

    const handleMessage = async (raw: Buffer | ArrayBuffer | Buffer[]) => {
      let msg: Record<string, unknown>;
      try {
        const text = Buffer.isBuffer(raw)
          ? raw.toString('utf8')
          : Array.isArray(raw)
            ? Buffer.concat(raw).toString('utf8')
            : Buffer.from(raw).toString('utf8');
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      const type = msg.type;

      if (type === 'auth') {
        const token = typeof msg.token === 'string' ? msg.token : '';
        const caller = await verifyBearerToken(token);
        if (!caller) {
          sendJsonToSocket(ws, { type: 'auth:error', error: 'Invalid or expired session token.' });
          return;
        }
        const profile = getOrCreateProfile(caller);

        // Re-autenticação no mesmo socket (ex.: token do Firebase renovado de hora a hora).
        // Antes criava uma sessão nova com roomId = null e o utilizador "saía" da sala.
        if (session && session.uid === caller.uid) {
          session.username = profile.username;
          session.avatarUrl = profile.avatarUrl;
          sendJsonToSocket(ws, { type: 'auth:refreshed', uid: caller.uid });
          return;
        }
        if (session) {
          // Outra conta no mesmo socket: limpar a sessão antiga como deve ser
          const oldSession: ClientSocket = session;
          removeClientFromRoom(oldSession);
          const oldSet = socketsByUid.get(oldSession.uid);
          if (oldSet) {
            oldSet.delete(oldSession);
            if (oldSet.size === 0) socketsByUid.delete(oldSession.uid);
          }
        }

        session = {
          ws,
          uid: caller.uid,
          username: profile.username,
          avatarUrl: profile.avatarUrl,
          isGuest: caller.isGuest,
          roomId: null,
          alive: true,
        };
        clientsByWs.set(ws, session);
        if (!socketsByUid.has(caller.uid)) socketsByUid.set(caller.uid, new Set());
        socketsByUid.get(caller.uid)!.add(session);
        sendJsonToSocket(ws, { type: 'auth:ok', uid: caller.uid });
        notifyFriendsPresence(caller.uid);
        return;
      }

      if (!session) {
        sendJsonToSocket(ws, { type: 'error', error: 'Authenticate WebSocket before sending events.' });
        return;
      }

      // Refresh latest username/avatar from store
      const latestProfile = store.profiles[session.uid];
      if (latestProfile) {
        session.username = latestProfile.username;
        session.avatarUrl = latestProfile.avatarUrl;
      }

      if (type === 'room:join') {
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const room = isValidId(roomId) ? store.rooms[roomId] : undefined;
        if (!room || room.status !== 'active') {
          sendJsonToSocket(ws, { type: 'room:error', error: 'Room does not exist or is closed.' });
          return;
        }
        if (room.bans.some((b) => b.uid === session!.uid)) {
          sendJsonToSocket(ws, { type: 'room:error', error: 'You are banned from this room.' });
          return;
        }
        if ((!room.isPublic || room.hasPasscode) && room.hostId !== session.uid && !room.admittedUids.includes(session.uid)) {
          sendJsonToSocket(ws, { type: 'room:error', error: 'Validate room access before joining.' });
          return;
        }

        if (session.roomId && session.roomId !== roomId) {
          removeClientFromRoom(session);
        }

        if (!liveRooms.has(roomId)) liveRooms.set(roomId, new Map());
        const roomMap = liveRooms.get(roomId)!;

        if (!roomMap.has(session.uid) && roomMap.size >= room.maxParticipants) {
          sendJsonToSocket(ws, { type: 'room:error', error: `Room is at full capacity (${room.maxParticipants}).` });
          return;
        }

        const alreadyPresent = roomMap.has(session.uid);
        session.roomId = roomId;

        const participant: RoomParticipantState = {
          uid: session.uid,
          roomId,
          username: session.username,
          avatarUrl: session.avatarUrl,
          isGuest: session.isGuest,
          isHost: room.hostId === session.uid,
          micMuted: typeof msg.micMuted === 'boolean' ? msg.micMuted : true,
          camEnabled: typeof msg.camEnabled === 'boolean' ? msg.camEnabled : false,
          screenSharing: false,
          screenHasAudio: false,
          speaking: false,
          joinedAt: alreadyPresent ? roomMap.get(session.uid)!.joinedAt : new Date().toISOString(),
        };

        roomMap.set(session.uid, participant);
        room.participantCount = roomMap.size;
        room.updatedAt = new Date().toISOString();

        const participants = mergeParticipantList(roomMap);
        sendJsonToSocket(ws, {
          type: 'room:joined',
          room: toRoomSummary(room, roomMap.size),
          participants,
          messages: room.messages,
        });

        if (!alreadyPresent) {
          const sysMsg = addRoomChatMessage(
            room,
            { uid: 'system', username: 'System', avatarUrl: '' },
            `${session.username} joined the room.`,
            'system'
          );
          if (sysMsg.ok) {
            broadcastToRoom(roomId, { type: 'chat:message', message: sysMsg.message });
          }
          broadcastToRoom(
            roomId,
            {
              type: 'room:participant-joined',
              roomId,
              participant,
              participantCount: roomMap.size,
            },
            session.uid
          );
        }
        scheduleSave(store);
        notifyFriendsPresence(session.uid);
        return;
      }

      if (type === 'room:leave') {
        removeClientFromRoom(session);
        return;
      }

      if (type === 'media:state') {
        if (!session.roomId) return;
        const roomMap = liveRooms.get(session.roomId);
        const participant = roomMap?.get(session.uid);
        if (!participant) return;
        if (typeof msg.micMuted === 'boolean') participant.micMuted = msg.micMuted;
        if (typeof msg.camEnabled === 'boolean') participant.camEnabled = msg.camEnabled;
        if (typeof msg.screenSharing === 'boolean') {
          const room = store.rooms[session.roomId];
          participant.screenSharing = room?.allowScreenShare ? msg.screenSharing : false;
        }
        if (typeof msg.screenHasAudio === 'boolean') participant.screenHasAudio = msg.screenHasAudio;
        if (typeof msg.camStreamId === 'string') participant.camStreamId = msg.camStreamId.slice(0, 64);
        if (typeof msg.screenStreamId === 'string') {
          const room = store.rooms[session.roomId];
          participant.screenStreamId = room?.allowScreenShare ? msg.screenStreamId.slice(0, 64) : '';
        }
        if (typeof msg.speaking === 'boolean') participant.speaking = msg.speaking;

        broadcastToRoom(session.roomId, {
          type: 'room:participant-updated',
          participant,
        });
        return;
      }

      if (type === 'webrtc:offer' || type === 'webrtc:answer' || type === 'webrtc:ice-candidate') {
        if (!session.roomId) return;
        const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
        if (!targetUid || targetUid === session.uid) return;
        const roomMap = liveRooms.get(session.roomId);
        if (!roomMap?.has(targetUid)) return;

        sendToUserInRoom(session.roomId, targetUid, {
          type,
          fromUid: session.uid,
          payload: msg.payload,
        });
        return;
      }

      if (type === 'chat:send') {
        if (!session.roomId) return;
        const room = store.rooms[session.roomId];
        if (!room || room.status !== 'active') return;
        if (room.bans.some((b) => b.uid === session!.uid)) return;
        const roomMap = liveRooms.get(session.roomId);
        if (!roomMap?.has(session.uid)) return;

        const created = addRoomChatMessage(
          room,
          { uid: session.uid, username: session.username, avatarUrl: session.avatarUrl },
          msg.content,
          'chat'
        );
        if (!created.ok) {
          sendJsonToSocket(ws, { type: 'chat:error', error: created.error });
          return;
        }
        scheduleSave(store);
        broadcastToRoom(session.roomId, {
          type: 'chat:message',
          message: created.message,
        });
        return;
      }

      if (type === 'soundboard:play') {
        if (!session.roomId) return;
        const room = store.rooms[session.roomId];
        if (!room || room.status !== 'active' || !room.allowSoundboard) {
          sendJsonToSocket(ws, { type: 'soundboard:error', error: 'Soundboard is disabled by the room host.' });
          return;
        }
        if (room.bans.some((b) => b.uid === session!.uid)) return;
        const roomMap = liveRooms.get(session.roomId);
        if (!roomMap?.has(session.uid)) return;
        const soundId = typeof msg.soundId === 'string' ? msg.soundId : '';
        const sound = isValidId(soundId) ? store.sounds[soundId] : undefined;
        if (!sound) return;
        if (sound.ownerId !== session.uid && !sound.isShared) return;

        activeSoundByRoom.set(session.roomId, { soundId: sound.id, uid: session.uid });
        broadcastToRoom(session.roomId, {
          type: 'soundboard:triggered',
          roomId: session.roomId,
          sound,
          triggeredBy: session.username,
          triggeredByUid: session.uid,
        });
        return;
      }

      // Parar o som para toda a sala (quem o tocou ou o anfitrião)
      if (type === 'soundboard:stop') {
        if (!session.roomId) return;
        const room = store.rooms[session.roomId];
        if (!room) return;
        const soundId = typeof msg.soundId === 'string' ? msg.soundId : '';
        const active = activeSoundByRoom.get(session.roomId);
        if (!active || active.soundId !== soundId) return;
        if (active.uid !== session.uid && room.hostId !== session.uid) return;
        activeSoundByRoom.delete(session.roomId);
        broadcastToRoom(session.roomId, {
          type: 'soundboard:stopped',
          roomId: session.roomId,
          soundId,
          stoppedBy: session.username,
        });
      }
    };

    ws.on('close', () => {
      if (session) {
        const closingUid = session.uid;
        removeClientFromRoom(session);
        clientsByWs.delete(ws);
        const set = socketsByUid.get(closingUid);
        if (set) {
          set.delete(session);
          if (set.size === 0) socketsByUid.delete(closingUid);
        }
        notifyFriendsPresence(closingUid);
      }
    });
  });

  // Heartbeat every 30s to clean stale sockets
  const heartbeat = setInterval(() => {
    for (const [ws, client] of clientsByWs.entries()) {
      if (!client.alive) {
        ws.terminate();
        continue;
      }
      client.alive = false;
      ws.ping();
    }
  }, 30000);

  wss.on('close', () => clearInterval(heartbeat));

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CallFoxy server listening on http://0.0.0.0:${PORT}`);
  });
}

// Não deixar uma promessa rejeitada esquecida derrubar o servidor
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start CallFoxy server:', err);
  process.exit(1);
});
