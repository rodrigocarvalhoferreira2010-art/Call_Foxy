import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  clearPendingRegistrationUsername,
  consumeGoogleRedirectResult,
  signInWithGoogleAccount,
  signInWithEmailAccount,
  registerWithEmailAccount,
  signOutFirebase,
  syncFirebaseUserProfile,
  syncFriendRequestToFirestore,
  syncFriendLinkToFirestore,
  syncDmMessageToFirestore,
  syncGroupToFirestore,
  syncGroupMessageToFirestore,
  waitForPendingRegistration,
} from '../firebase';
import { useLanguage } from './useLanguage';
import { API_BASE_URL, buildApiUrl, buildWsUrl, resolveMediaUrl } from '../config/api';
import type { LanguageCode } from '../utils/validation';

export { API_BASE_URL };
import type {
  ChatMessage,
  DirectMessageRecord,
  DirectThreadSummary,
  FriendRequestRecord,
  GroupChatSummary,
  GroupMessageRecord,
  PublicUserSummary,
  RoomBanRecord,
  RoomInvitationRecord,
  RoomParticipantState,
  RoomSummary,
  SoundboardClip,
  UserIdentity,
} from '../types/callfoxy';

export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export type ActiveNavSection = 'home' | 'browse' | 'create' | 'social' | 'profile' | 'settings' | 'room';
export type SocialTab = 'friends' | 'dms' | 'groups';

interface CallFoxyContextValue {
  authReady: boolean;
  user: UserIdentity | null;
  firebaseUser: FirebaseUser | null;
  token: string | null;
  wsStatus: 'disconnected' | 'connecting' | 'connected';
  activeSection: ActiveNavSection;
  setActiveSection: (section: ActiveNavSection) => void;
  socialTab: SocialTab;
  setSocialTab: (tab: SocialTab) => void;
  rooms: RoomSummary[];
  loadingRooms: boolean;
  activeRoom: RoomSummary | null;
  activeRoomInviteCode: string | null;
  participants: RoomParticipantState[];
  messages: ChatMessage[];
  bans: RoomBanRecord[];
  invitations: RoomInvitationRecord[];
  sounds: SoundboardClip[];
  playingSoundId: string | null;
  mutedSoundboardUids: Record<string, boolean>;
  toggleMuteUserSoundboard: (targetUid: string, username?: string) => void;
  toasts: ToastItem[];
  pushToast: (tone: ToastItem['tone'], message: string) => void;
  dismissToast: (id: string) => void;
  changeLanguage: (lang: LanguageCode) => void;
  enterAsGuest: (username: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (email: string, password: string, username?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshRooms: () => Promise<void>;
  createRoom: (payload: Record<string, unknown>) => Promise<RoomSummary | null>;
  joinRoom: (options: { roomId?: string; passcode?: string; inviteCode?: string }) => Promise<boolean>;
  leaveRoom: () => void;
  sendChatMessage: (content: string) => void;
  updateProfile: (patch: Partial<UserIdentity>, options?: { silent?: boolean }) => Promise<UserIdentity | null>;
  setSoundboardPrefs: (patch: { soundboardVolume?: number; soundboardMuted?: boolean }) => void;
  uploadAvatar: (file: File) => Promise<string | null>;
  refreshSounds: () => Promise<void>;
  uploadSound: (file: File, meta: { title: string; category: string; isShared: boolean }) => Promise<SoundboardClip | null>;
  toggleShareSound: (soundId: string, isShared: boolean) => Promise<void>;
  deleteSound: (soundId: string) => Promise<void>;
  playSoundClip: (sound: SoundboardClip, shareToRoom: boolean) => void;
  stopSoundClip: () => void;
  sendWsMessage: (payload: Record<string, unknown>) => void;
  registerSignalListener: (fn: (event: { type: string; fromUid?: string; payload?: unknown }) => void) => () => void;
  registerModForceListener: (fn: (event: { action: 'mute' | 'disable-cam'; by: string }) => void) => () => void;
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  refreshActiveRoomDetails: () => Promise<void>;
  roomEpoch: number;
  iceServers: RTCIceServer[] | undefined;
  // Social (Friends, DMs, Private Groups)
  friends: PublicUserSummary[];
  incomingRequests: FriendRequestRecord[];
  outgoingRequests: FriendRequestRecord[];
  dmThreads: DirectThreadSummary[];
  groups: GroupChatSummary[];
  activeDmThreadId: string | null;
  dmMessagesByThread: Record<string, DirectMessageRecord[]>;
  activeGroupId: string | null;
  groupMessagesByGroup: Record<string, GroupMessageRecord[]>;
  socialUnreadCount: number;
  refreshSocialOverview: () => Promise<void>;
  searchSocialUsers: (query: string) => Promise<PublicUserSummary[]>;
  sendFriendRequest: (targetUid: string, targetName?: string) => Promise<boolean>;
  respondFriendRequest: (requestId: string, action: 'accept' | 'decline') => Promise<boolean>;
  removeFriend: (friendUid: string, friendName?: string) => Promise<void>;
  openDmWithUser: (targetUid: string, options?: { navigate?: boolean }) => Promise<DirectThreadSummary | null>;
  selectDmThread: (threadId: string | null) => Promise<void>;
  sendDmMessage: (threadId: string, content: string) => Promise<boolean>;
  createPrivateGroup: (name: string, memberIds: string[]) => Promise<GroupChatSummary | null>;
  inviteUserToGroup: (groupId: string, targetUid: string, targetName?: string) => Promise<boolean>;
  leavePrivateGroup: (groupId: string) => Promise<void>;
  selectGroup: (groupId: string | null) => Promise<void>;
  sendGroupMessage: (groupId: string, content: string) => Promise<boolean>;
  startGroupCall: (groupId: string) => Promise<boolean>;
  joinGroupCall: (group: GroupChatSummary) => Promise<boolean>;
}

const CallFoxyContext = createContext<CallFoxyContextValue | null>(null);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readJson(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return { error: res.ok ? 'Unexpected server response.' : `Server error (${res.status}). Try again in a moment.` };
  }
}

async function compressAvatarImage(file: File): Promise<string> {
  const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  try {
    const bitmapUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = bitmapUrl;
      });
      const max = 512;
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', 0.86);
    } finally {
      URL.revokeObjectURL(bitmapUrl);
    }
  } catch {
    return readAsDataUrl(file);
  }
}

export const MAX_SOUND_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const GUEST_TOKEN_KEY = 'callfoxy_guest_token';
const MUTED_SB_STORAGE_KEY = 'callfoxy_muted_sb_uids';

function readStoredGuestToken(): string | null {
  try {
    return window.localStorage.getItem(GUEST_TOKEN_KEY);
  } catch {
    return null;
  }
}

function storeGuestToken(value: string | null): void {
  try {
    if (value) window.localStorage.setItem(GUEST_TOKEN_KEY, value);
    else window.localStorage.removeItem(GUEST_TOKEN_KEY);
  } catch {
    // ignore
  }
}

function readMutedSbUids(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(MUTED_SB_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function useCallFoxy() {
  const ctx = useContext(CallFoxyContext);
  if (!ctx) throw new Error('useCallFoxy must be used inside CallFoxyProvider');
  return ctx;
}

export function CallFoxyProvider({ children }: { children: React.ReactNode }) {
  const { setLanguage: setUiLanguage, syncLanguageFromProfile, t } = useLanguage();

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [guestToken, setGuestToken] = useState<string | null>(() => readStoredGuestToken());
  const [token, setToken] = useState<string | null>(() => readStoredGuestToken());
  const [guestRestoring, setGuestRestoring] = useState<boolean>(() => Boolean(readStoredGuestToken()));
  const [roomEpoch, setRoomEpoch] = useState(0);
  const [iceServers, setIceServers] = useState<RTCIceServer[] | undefined>(undefined);
  const [user, setUser] = useState<UserIdentity | null>(null);

  const [activeSection, setActiveSection] = useState<ActiveNavSection>('home');
  const [socialTab, setSocialTab] = useState<SocialTab>('friends');
  const [wsStatus, setWsStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');

  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);

  const [activeRoom, setActiveRoom] = useState<RoomSummary | null>(null);
  const [activeRoomInviteCode, setActiveRoomInviteCode] = useState<string | null>(null);
  const [participants, setParticipants] = useState<RoomParticipantState[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [bans, setBans] = useState<RoomBanRecord[]>([]);
  const [invitations, setInvitations] = useState<RoomInvitationRecord[]>([]);
  const [sounds, setSounds] = useState<SoundboardClip[]>([]);
  const [playingSoundId, setPlayingSoundId] = useState<string | null>(null);
  const [mutedSoundboardUids, setMutedSoundboardUids] = useState<Record<string, boolean>>(() => readMutedSbUids());
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Social state
  const [friends, setFriends] = useState<PublicUserSummary[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestRecord[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestRecord[]>([]);
  const [dmThreads, setDmThreads] = useState<DirectThreadSummary[]>([]);
  const [groups, setGroups] = useState<GroupChatSummary[]>([]);
  const [activeDmThreadId, setActiveDmThreadId] = useState<string | null>(null);
  const [dmMessagesByThread, setDmMessagesByThread] = useState<Record<string, DirectMessageRecord[]>>({});
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [groupMessagesByGroup, setGroupMessagesByGroup] = useState<Record<string, GroupMessageRecord[]>>({});

  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;
  const guestTokenRef = useRef<string | null>(guestToken);
  guestTokenRef.current = guestToken;
  const userRef = useRef<UserIdentity | null>(null);
  userRef.current = user;
  const activeRoomRef = useRef<RoomSummary | null>(null);
  activeRoomRef.current = activeRoom;
  const activeSectionRef = useRef<ActiveNavSection>(activeSection);
  activeSectionRef.current = activeSection;
  const socialTabRef = useRef<SocialTab>(socialTab);
  socialTabRef.current = socialTab;
  const activeDmThreadIdRef = useRef<string | null>(activeDmThreadId);
  activeDmThreadIdRef.current = activeDmThreadId;
  const activeGroupIdRef = useRef<string | null>(activeGroupId);
  activeGroupIdRef.current = activeGroupId;
  const mutedSoundboardUidsRef = useRef<Record<string, boolean>>(mutedSoundboardUids);
  mutedSoundboardUidsRef.current = mutedSoundboardUids;
  const tRef = useRef(t);
  tRef.current = t;

  const wsRef = useRef<WebSocket | null>(null);
  const signalListenersRef = useRef<Set<(event: { type: string; fromUid?: string; payload?: unknown }) => void>>(new Set());
  const modListenersRef = useRef<Set<(event: { action: 'mute' | 'disable-cam'; by: string }) => void>>(new Set());
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const playingInfoRef = useRef<{ soundId: string; fromRoom: boolean } | null>(null);
  const prefsSaveTimerRef = useRef<number | null>(null);

  const pushToast = useCallback((tone: ToastItem['tone'], message: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) =>
      prev.some((item) => item.message === message && item.tone === tone)
        ? prev
        : [...prev.slice(-3), { id, tone, message }]
    );
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const apiFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(buildApiUrl(path), { ...init, headers });
  }, []);

  const changeLanguage = useCallback(
    (lang: LanguageCode) => {
      setUiLanguage(lang);
      if (!tokenRef.current || !userRef.current) return;
      setUser((prev) => (prev ? { ...prev, preferredLanguage: lang } : prev));
      apiFetch('/api/profiles/me', {
        method: 'PUT',
        body: JSON.stringify({ preferredLanguage: lang }),
      })
        .then(async (res) => {
          if (res.ok) {
            const data = await readJson(res);
            if (data.profile) {
              setUser(data.profile);
              syncFirebaseUserProfile(data.profile).catch(() => undefined);
            }
          }
        })
        .catch(() => undefined);
    },
    [apiFetch, setUiLanguage]
  );

  const playLocalAudioUrl = useCallback((sound: SoundboardClip, fromRoom = false) => {
    const curUser = userRef.current;
    if (curUser?.soundboardMuted) return;

    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current = null;
    }
    const audio = new Audio(resolveMediaUrl(sound.fileUrl));
    audio.volume = curUser?.soundboardVolume ?? 0.8;
    audioPlayerRef.current = audio;
    playingInfoRef.current = { soundId: sound.id, fromRoom };
    setPlayingSoundId(sound.id);
    const clear = () => {
      if (audioPlayerRef.current === audio) {
        audioPlayerRef.current = null;
        playingInfoRef.current = null;
        setPlayingSoundId(null);
      }
    };
    audio.onended = clear;
    audio.onerror = clear;
    audio.play().catch(clear);
  }, []);

  const stopLocalAudio = useCallback(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
      audioPlayerRef.current = null;
    }
    playingInfoRef.current = null;
    setPlayingSoundId(null);
  }, []);

  const stopSoundClip = useCallback(() => {
    const info = playingInfoRef.current;
    if (info?.fromRoom && activeRoomRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'soundboard:stop', soundId: info.soundId }));
    }
    stopLocalAudio();
  }, [stopLocalAudio]);

  const toggleMuteUserSoundboard = useCallback(
    (targetUid: string, username?: string) => {
      setMutedSoundboardUids((prev) => {
        const nextMuted = !prev[targetUid];
        const next = { ...prev };
        if (nextMuted) next[targetUid] = true;
        else delete next[targetUid];
        try {
          window.localStorage.setItem(MUTED_SB_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        const displayName = username || targetUid;
        pushToast(
          'info',
          nextMuted
            ? tRef.current('toast.soundMutedForUser', { name: displayName })
            : tRef.current('toast.soundUnmutedForUser', { name: displayName })
        );
        return next;
      });
    },
    [pushToast]
  );

  const refreshSocialOverview = useCallback(async () => {
    if (!tokenRef.current) return;
    try {
      const res = await apiFetch('/api/social/overview');
      if (!res.ok) return;
      const data = await readJson(res);
      setFriends(Array.isArray(data.friends) ? data.friends : []);
      setIncomingRequests(Array.isArray(data.incomingRequests) ? data.incomingRequests : []);
      setOutgoingRequests(Array.isArray(data.outgoingRequests) ? data.outgoingRequests : []);
      setDmThreads(Array.isArray(data.dmThreads) ? data.dmThreads : []);
      setGroups(Array.isArray(data.groups) ? data.groups : []);
    } catch {
      // ignore transient offline errors
    }
  }, [apiFetch]);

  // Restore saved guest session
  useEffect(() => {
    const stored = readStoredGuestToken();
    if (!stored) return;
    let cancelled = false;
    fetch(buildApiUrl('/api/profiles/me'), { headers: { Authorization: `Bearer ${stored}` } })
      .then(async (res) => {
        if (cancelled) return;
        if (res.ok) {
          const data = await readJson(res);
          setUser((prev) => prev ?? data.profile);
          if (data.profile?.preferredLanguage) {
            syncLanguageFromProfile(data.profile.preferredLanguage);
          }
        } else if (res.status === 401 || res.status === 403) {
          storeGuestToken(null);
          setGuestToken(null);
          setToken((prev) => (prev === stored ? null : prev));
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setGuestRestoring(false);
      });
    return () => {
      cancelled = true;
    };
  }, [syncLanguageFromProfile]);

  // Consume pending Google redirect result (standalone / Android WebView)
  useEffect(() => {
    consumeGoogleRedirectResult().then(({ error }) => {
      if (!error) return;
      if (error.includes('operation-not-supported') || error.includes('unauthorized-domain')) {
        pushToast('error', tRef.current('auth.googleRedirectFailed'));
      } else if (!error.includes('popup-closed-by-user')) {
        pushToast('error', error);
      }
    });
  }, [pushToast]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        try {
          const pendingUsername = await waitForPendingRegistration();
          clearPendingRegistrationUsername();

          const idToken = await fbUser.getIdToken(Boolean(pendingUsername));
          const currentGuestToken = guestTokenRef.current;
          if (currentGuestToken) {
            const upgradeRes = await fetch(buildApiUrl('/api/auth/upgrade'), {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${idToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ guestToken: currentGuestToken }),
            });
            setGuestToken(null);
            storeGuestToken(null);
            if (upgradeRes.ok) {
              const data = await readJson(upgradeRes);
              setToken(idToken);
              setUser(data.profile);
              syncLanguageFromProfile(data.profile?.preferredLanguage);
              await syncFirebaseUserProfile(data.profile).catch(() => undefined);
              pushToast('success', 'Guest profile upgraded to your permanent CallFoxy account.');
              setAuthReady(true);
              return;
            }
          }

          setToken(idToken);
          const profileRes = await fetch(buildApiUrl('/api/profiles/me'), {
            headers: { Authorization: `Bearer ${idToken}` },
          });
          if (profileRes.ok) {
            const data = await readJson(profileRes);
            let finalProfile = data.profile;
            if (pendingUsername && finalProfile && finalProfile.username !== pendingUsername) {
              const patchRes = await fetch(buildApiUrl('/api/profiles/me'), {
                method: 'PUT',
                headers: {
                  Authorization: `Bearer ${idToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ username: pendingUsername }),
              });
              if (patchRes.ok) {
                const patched = await readJson(patchRes);
                if (patched.profile) finalProfile = patched.profile;
              }
            }
            setUser(finalProfile);
            syncLanguageFromProfile(finalProfile?.preferredLanguage);
            if (finalProfile) {
              await syncFirebaseUserProfile(finalProfile).catch(() => undefined);
            }
          }
        } catch (err) {
          console.error('Auth initialization error:', err);
        }
      } else if (!guestTokenRef.current) {
        setToken(null);
        setUser(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [pushToast, syncLanguageFromProfile]);

  // Periodically refresh Firebase ID token
  useEffect(() => {
    if (!firebaseUser) return;
    const id = window.setInterval(async () => {
      try {
        const fresh = await firebaseUser.getIdToken(true);
        setToken(fresh);
      } catch {
        // ignore
      }
    }, 45 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [firebaseUser]);

  // Persistent WebSocket Connection
  const hasToken = Boolean(token);
  useEffect(() => {
    if (!hasToken) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsStatus('disconnected');
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (cancelled) return;
      setWsStatus('connecting');
      const ws = new WebSocket(buildWsUrl('/ws'));
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token: tokenRef.current }));
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }

        const evtType = msg.type as string;
        if (evtType === 'auth:refreshed') {
          // Token refreshed on existing socket
        } else if (evtType === 'auth:ok') {
          setWsStatus('connected');
          refreshSocialOverview();
          if (activeRoomRef.current) {
            ws.send(JSON.stringify({ type: 'room:join', roomId: activeRoomRef.current.id }));
          }
        } else if (evtType === 'room:joined') {
          setRoomEpoch((e) => e + 1);
          if (msg.room) setActiveRoom(msg.room as RoomSummary);
          if (Array.isArray(msg.participants)) setParticipants(msg.participants as RoomParticipantState[]);
          if (Array.isArray(msg.messages)) setMessages(msg.messages as ChatMessage[]);
        } else if (evtType === 'room:participant-joined') {
          const p = msg.participant as RoomParticipantState;
          if (p) {
            setParticipants((prev) => [...prev.filter((x) => x.uid !== p.uid), p]);
          }
          if (typeof msg.participantCount === 'number') {
            setActiveRoom((prev) => (prev ? { ...prev, participantCount: msg.participantCount as number } : prev));
          }
        } else if (evtType === 'room:participant-left') {
          const uid = msg.uid as string;
          setParticipants((prev) => prev.filter((x) => x.uid !== uid));
          if (typeof msg.participantCount === 'number') {
            setActiveRoom((prev) => (prev ? { ...prev, participantCount: msg.participantCount as number } : prev));
          }
        } else if (evtType === 'room:participant-updated') {
          const p = msg.participant as RoomParticipantState;
          if (p) {
            setParticipants((prev) => prev.map((x) => (x.uid === p.uid ? p : x)));
          }
        } else if (evtType === 'chat:message') {
          const message = msg.message as ChatMessage;
          if (message) {
            setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
          }
        } else if (evtType === 'soundboard:triggered') {
          const sound = msg.sound as SoundboardClip;
          const triggeredBy = msg.triggeredBy as string;
          const triggeredByUid = typeof msg.triggeredByUid === 'string' ? msg.triggeredByUid : '';
          if (sound) {
            if (triggeredByUid && mutedSoundboardUidsRef.current[triggeredByUid]) {
              return;
            }
            playLocalAudioUrl(sound, true);
            if (triggeredByUid !== userRef.current?.uid) {
              pushToast('info', `${triggeredBy} played "${sound.title}"`);
            }
          }
        } else if (evtType === 'soundboard:stopped') {
          if (playingInfoRef.current && playingInfoRef.current.soundId === msg.soundId) {
            stopLocalAudio();
          }
        } else if (evtType === 'soundboard:error' || evtType === 'chat:error' || evtType === 'room:error') {
          pushToast('error', String(msg.error || 'Action failed.'));
        } else if (evtType === 'room:updated') {
          if (msg.room) {
            const updated = msg.room as RoomSummary;
            setActiveRoom(updated);
            setRooms((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
          }
        } else if (evtType === 'room:closed' || evtType === 'room:kicked' || evtType === 'room:banned') {
          pushToast('warning', String(msg.reason || 'Disconnected from room.'));
          setRoomEpoch(0);
          setActiveRoom(null);
          setParticipants([]);
          setMessages([]);
          setActiveSection('browse');
        } else if (evtType === 'mod:force-media') {
          const action = msg.action as 'mute' | 'disable-cam';
          const by = String(msg.by || 'Host');
          pushToast('warning', action === 'mute' ? `Muted by host (${by}).` : `Camera disabled by host (${by}).`);
          for (const listener of modListenersRef.current) {
            listener({ action, by });
          }
        } else if (evtType === 'webrtc:offer' || evtType === 'webrtc:answer' || evtType === 'webrtc:ice-candidate') {
          for (const listener of signalListenersRef.current) {
            listener({
              type: evtType,
              fromUid: msg.fromUid as string,
              payload: msg.payload,
            });
          }
        } else if (evtType === 'social:presence') {
          const uid = typeof msg.uid === 'string' ? msg.uid : '';
          const online = Boolean(msg.online);
          const status = msg.status as PublicUserSummary['status'];
          const activeRoomId = (msg.activeRoomId as string | null | undefined) ?? null;
          const username = typeof msg.username === 'string' ? msg.username : undefined;
          if (uid) {
            const patchUser = (u: PublicUserSummary): PublicUserSummary =>
              u.uid === uid
                ? { ...u, online, status: status || u.status, activeRoomId, username: username || u.username }
                : u;
            setFriends((prev) => prev.map(patchUser));
            setDmThreads((prev) => prev.map((th) => ({ ...th, otherUser: patchUser(th.otherUser) })));
            setGroups((prev) => prev.map((g) => ({ ...g, members: g.members.map(patchUser) })));
          }
        } else if (evtType === 'social:updated') {
          refreshSocialOverview();
        } else if (evtType === 'social:dm-message') {
          const threadId = typeof msg.threadId === 'string' ? msg.threadId : '';
          const dm = msg.message as DirectMessageRecord | undefined;
          if (threadId && dm) {
            setDmMessagesByThread((prev) => {
              const existing = prev[threadId] || [];
              if (existing.some((m) => m.id === dm.id)) return prev;
              return { ...prev, [threadId]: [...existing, dm] };
            });
            const isViewingThread =
              activeSectionRef.current === 'social' &&
              socialTabRef.current === 'dms' &&
              activeDmThreadIdRef.current === threadId;
            const isFromOther = dm.senderId !== userRef.current?.uid;

            let foundThread = false;
            setDmThreads((prev) => {
              const updated = prev.map((th) => {
                if (th.id !== threadId) return th;
                foundThread = true;
                return {
                  ...th,
                  lastMessage: dm,
                  updatedAt: dm.createdAt,
                  unreadCount: isFromOther && !isViewingThread ? th.unreadCount + 1 : 0,
                };
              });
              return updated.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            });
            if (!foundThread) {
              refreshSocialOverview();
            }
            if (isViewingThread && isFromOther) {
              apiFetch(`/api/social/dm/${threadId}/read`, { method: 'POST' }).catch(() => undefined);
            } else if (isFromOther) {
              pushToast('info', tRef.current('toast.newDm', { name: dm.senderName }));
            }
          }
        } else if (evtType === 'social:group-message') {
          const groupId = typeof msg.groupId === 'string' ? msg.groupId : '';
          const groupName = typeof msg.groupName === 'string' ? msg.groupName : '';
          const gm = msg.message as GroupMessageRecord | undefined;
          if (groupId && gm) {
            setGroupMessagesByGroup((prev) => {
              const existing = prev[groupId] || [];
              if (existing.some((m) => m.id === gm.id)) return prev;
              return { ...prev, [groupId]: [...existing, gm] };
            });
            const isViewingGroup =
              activeSectionRef.current === 'social' &&
              socialTabRef.current === 'groups' &&
              activeGroupIdRef.current === groupId;
            const isFromOther = gm.senderId !== userRef.current?.uid;

            let foundGroup = false;
            setGroups((prev) => {
              const updated = prev.map((g) => {
                if (g.id !== groupId) return g;
                foundGroup = true;
                return {
                  ...g,
                  lastMessage: gm,
                  updatedAt: gm.createdAt,
                  unreadCount: isFromOther && !isViewingGroup ? g.unreadCount + 1 : 0,
                };
              });
              return updated.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            });
            if (!foundGroup || msg.refresh) {
              refreshSocialOverview();
            }
            if (isViewingGroup && isFromOther) {
              apiFetch(`/api/social/groups/${groupId}/read`, { method: 'POST' }).catch(() => undefined);
            } else if (isFromOther && gm.type === 'chat') {
              pushToast(
                'info',
                tRef.current('toast.newGroupMsg', { name: gm.senderName, group: groupName || 'Group' })
              );
            }
          }
        } else if (evtType === 'social:group-call') {
          const groupId = typeof msg.groupId === 'string' ? msg.groupId : '';
          const groupName = typeof msg.groupName === 'string' ? msg.groupName : '';
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          const inviteCode = typeof msg.inviteCode === 'string' ? msg.inviteCode : '';
          const startedBy = typeof msg.startedBy === 'string' ? msg.startedBy : '';
          const startedByUid = typeof msg.startedByUid === 'string' ? msg.startedByUid : '';
          const gm = msg.message as GroupMessageRecord | undefined;
          if (groupId && gm) {
            setGroupMessagesByGroup((prev) => {
              const existing = prev[groupId] || [];
              if (existing.some((m) => m.id === gm.id)) return prev;
              return { ...prev, [groupId]: [...existing, gm] };
            });
            setGroups((prev) =>
              prev
                .map((g) =>
                  g.id === groupId
                    ? {
                        ...g,
                        activeRoomId: roomId,
                        activeInviteCode: inviteCode,
                        lastMessage: gm,
                        updatedAt: gm.createdAt,
                      }
                    : g
                )
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            );
            if (startedByUid !== userRef.current?.uid) {
              pushToast('info', `${groupName}: ${tRef.current('social.groupCallStarted', { name: startedBy })}`);
            }
          } else {
            refreshSocialOverview();
          }
        }
      };

      ws.onclose = () => {
        setWsStatus('disconnected');
        if (!cancelled && tokenRef.current) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [apiFetch, hasToken, playLocalAudioUrl, pushToast, refreshSocialOverview, stopLocalAudio]);

  // Re-auth on existing socket when Firebase token rotates
  const lastSentTokenRef = useRef<string | null>(null);
  useEffect(() => {
    const ws = wsRef.current;
    if (!token || !ws || ws.readyState !== WebSocket.OPEN) {
      lastSentTokenRef.current = token;
      return;
    }
    if (lastSentTokenRef.current !== null && lastSentTokenRef.current !== token) {
      ws.send(JSON.stringify({ type: 'auth', token }));
    }
    lastSentTokenRef.current = token;
  }, [token]);

  const sendWsMessage = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const registerSignalListener = useCallback(
    (fn: (event: { type: string; fromUid?: string; payload?: unknown }) => void) => {
      signalListenersRef.current.add(fn);
      return () => {
        signalListenersRef.current.delete(fn);
      };
    },
    []
  );

  const registerModForceListener = useCallback(
    (fn: (event: { action: 'mute' | 'disable-cam'; by: string }) => void) => {
      modListenersRef.current.add(fn);
      return () => {
        modListenersRef.current.delete(fn);
      };
    },
    []
  );

  const refreshRooms = useCallback(async () => {
    if (!tokenRef.current) return;
    setLoadingRooms(true);
    try {
      const res = await apiFetch('/api/rooms');
      if (res.ok) {
        const data = await readJson(res);
        setRooms(data.rooms || []);
      }
    } finally {
      setLoadingRooms(false);
    }
  }, [apiFetch]);

  const refreshSounds = useCallback(async () => {
    if (!tokenRef.current) return;
    const res = await apiFetch('/api/soundboard');
    if (res.ok) {
      const data = await readJson(res);
      setSounds(data.sounds || []);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (hasToken) {
      refreshRooms();
      refreshSounds();
      refreshSocialOverview();
      apiFetch('/api/ice-servers')
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.iceServers)) setIceServers(data.iceServers as RTCIceServer[]);
        })
        .catch(() => undefined);
    }
  }, [apiFetch, hasToken, refreshRooms, refreshSocialOverview, refreshSounds]);

  const enterAsGuest = useCallback(
    async (username: string) => {
      const res = await fetch(buildApiUrl('/api/auth/guest'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not start guest session.');
      }
      setGuestToken(data.token);
      storeGuestToken(data.token);
      setToken(data.token);
      setUser(data.profile);
      syncLanguageFromProfile(data.profile?.preferredLanguage);
      pushToast('success', tRef.current('toast.guestEntered', { name: data.profile.username }));
    },
    [pushToast, syncLanguageFromProfile]
  );

  const loginWithGoogle = useCallback(async () => {
    await signInWithGoogleAccount();
  }, []);

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAccount(email, password);
  }, []);

  const registerWithEmail = useCallback(async (email: string, password: string, username?: string) => {
    await registerWithEmailAccount(email, password, username);
  }, []);

  const logout = useCallback(async () => {
    if (activeRoomRef.current) {
      sendWsMessage({ type: 'room:leave' });
    }
    stopLocalAudio();
    setActiveRoom(null);
    setParticipants([]);
    setMessages([]);
    setRoomEpoch(0);
    setFriends([]);
    setIncomingRequests([]);
    setOutgoingRequests([]);
    setDmThreads([]);
    setGroups([]);
    setActiveDmThreadId(null);
    setDmMessagesByThread({});
    setActiveGroupId(null);
    setGroupMessagesByGroup({});
    setGuestToken(null);
    storeGuestToken(null);
    setToken(null);
    setUser(null);
    setActiveSection('home');
    if (firebaseUser) {
      await signOutFirebase();
    }
    pushToast('info', tRef.current('toast.signedOut'));
  }, [firebaseUser, pushToast, sendWsMessage, stopLocalAudio]);

  const createRoom = useCallback(
    async (payload: Record<string, unknown>): Promise<RoomSummary | null> => {
      const res = await apiFetch('/api/rooms', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await readJson(res);
      if (!res.ok) {
        pushToast('error', data.error || 'Could not create room.');
        return null;
      }
      const createdRoom = data.room as RoomSummary;
      setActiveRoomInviteCode(data.inviteCode || null);
      setInvitations(data.invitations || []);
      setBans([]);
      setRooms((prev) => [createdRoom, ...prev]);
      pushToast('success', `Room "${createdRoom.name}" created.`);
      return createdRoom;
    },
    [apiFetch, pushToast]
  );

  const joinRoom = useCallback(
    async (options: { roomId?: string; passcode?: string; inviteCode?: string }): Promise<boolean> => {
      const res = await apiFetch('/api/rooms/join', {
        method: 'POST',
        body: JSON.stringify(options),
      });
      const data = await readJson(res);
      if (!res.ok) {
        pushToast('error', data.error || 'Unable to join room.');
        return false;
      }
      const room = data.room as RoomSummary;
      setRoomEpoch(0);
      setActiveRoom(room);
      setActiveRoomInviteCode(data.inviteCode || null);
      setParticipants(data.participants || []);
      setMessages(data.messages || []);
      setInvitations(data.invitations || []);
      setBans(data.bans || []);
      setActiveSection('room');
      sendWsMessage({ type: 'room:join', roomId: room.id, micMuted: true, camEnabled: false });
      return true;
    },
    [apiFetch, pushToast, sendWsMessage]
  );

  const refreshActiveRoomDetails = useCallback(async () => {
    if (!activeRoomRef.current) return;
    const res = await apiFetch(`/api/rooms/${activeRoomRef.current.id}`);
    if (res.ok) {
      const data = await readJson(res);
      setActiveRoom(data.room);
      if (data.inviteCode) setActiveRoomInviteCode(data.inviteCode);
      if (data.invitations) setInvitations(data.invitations);
      if (data.bans) setBans(data.bans);
    }
  }, [apiFetch]);

  const leaveRoom = useCallback(() => {
    sendWsMessage({ type: 'room:leave' });
    setRoomEpoch(0);
    setActiveRoom(null);
    setActiveRoomInviteCode(null);
    setParticipants([]);
    setMessages([]);
    setInvitations([]);
    setBans([]);
    setActiveSection('browse');
    refreshRooms();
  }, [refreshRooms, sendWsMessage]);

  const sendChatMessage = useCallback(
    (content: string) => {
      sendWsMessage({ type: 'chat:send', content });
    },
    [sendWsMessage]
  );

  const updateProfile = useCallback(
    async (patch: Partial<UserIdentity>, options?: { silent?: boolean }): Promise<UserIdentity | null> => {
      const res = await apiFetch('/api/profiles/me', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await readJson(res);
      if (!res.ok) {
        pushToast('error', data.error || 'Could not update profile.');
        return null;
      }
      setUser(data.profile);
      if (data.profile?.preferredLanguage) {
        syncLanguageFromProfile(data.profile.preferredLanguage);
      }
      await syncFirebaseUserProfile(data.profile).catch(() => undefined);
      if (!options?.silent) pushToast('success', tRef.current('toast.profileSaved'));
      return data.profile;
    },
    [apiFetch, pushToast, syncLanguageFromProfile]
  );

  const setSoundboardPrefs = useCallback(
    (patch: { soundboardVolume?: number; soundboardMuted?: boolean }) => {
      setUser((prev) => (prev ? { ...prev, ...patch } : prev));
      if (typeof patch.soundboardVolume === 'number' && audioPlayerRef.current) {
        audioPlayerRef.current.volume = Math.max(0, Math.min(1, patch.soundboardVolume));
      }
      if (patch.soundboardMuted) stopLocalAudio();
      if (prefsSaveTimerRef.current) window.clearTimeout(prefsSaveTimerRef.current);
      prefsSaveTimerRef.current = window.setTimeout(() => {
        prefsSaveTimerRef.current = null;
        const cur = userRef.current;
        if (!cur) return;
        apiFetch('/api/profiles/me', {
          method: 'PUT',
          body: JSON.stringify({ soundboardVolume: cur.soundboardVolume, soundboardMuted: cur.soundboardMuted }),
        }).catch(() => undefined);
      }, 700);
    },
    [apiFetch, stopLocalAudio]
  );

  const uploadAvatar = useCallback(
    async (file: File): Promise<string | null> => {
      if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
        pushToast('error', 'Choose an image file (JPG, PNG or WebP).');
        return null;
      }
      const dataUrl = await compressAvatarImage(file);
      if (dataUrl.length > 2 * 1024 * 1024) {
        pushToast('error', 'This image could not be compressed. Try a JPG or PNG under 1.5 MB.');
        return null;
      }
      const res = await apiFetch('/api/uploads/avatar', {
        method: 'POST',
        body: JSON.stringify({ dataBase64: dataUrl }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        pushToast('error', data.error || 'Avatar upload failed.');
        return null;
      }
      setUser(data.profile);
      await syncFirebaseUserProfile(data.profile).catch(() => undefined);
      pushToast('success', tRef.current('toast.avatarUpdated'));
      return data.avatarUrl;
    },
    [apiFetch, pushToast]
  );

  const uploadSound = useCallback(
    async (
      file: File,
      meta: { title: string; category: string; isShared: boolean }
    ): Promise<SoundboardClip | null> => {
      if (file.size > MAX_SOUND_UPLOAD_BYTES) {
        pushToast('error', 'Audio file exceeds the 10 MB limit.');
        return null;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await apiFetch('/api/soundboard', {
        method: 'POST',
        body: JSON.stringify({
          title: meta.title,
          category: meta.category,
          isShared: meta.isShared,
          mimeType: file.type || 'audio/mpeg',
          dataBase64: dataUrl,
        }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        pushToast('error', data.error || 'Could not upload audio clip.');
        return null;
      }
      const clip = data.sound as SoundboardClip;
      setSounds((prev) => [clip, ...prev]);
      pushToast('success', `Uploaded "${clip.title}".`);
      return clip;
    },
    [apiFetch, pushToast]
  );

  const toggleShareSound = useCallback(
    async (soundId: string, isShared: boolean) => {
      const res = await apiFetch(`/api/soundboard/${soundId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isShared }),
      });
      if (res.ok) {
        const data = await readJson(res);
        setSounds((prev) => prev.map((s) => (s.id === soundId ? data.sound : s)));
      }
    },
    [apiFetch]
  );

  const deleteSound = useCallback(
    async (soundId: string) => {
      const res = await apiFetch(`/api/soundboard/${soundId}`, { method: 'DELETE' });
      if (res.ok) {
        setSounds((prev) => prev.filter((s) => s.id !== soundId));
        if (playingSoundId === soundId) stopSoundClip();
        pushToast('info', 'Sound removed.');
      }
    },
    [apiFetch, playingSoundId, pushToast, stopSoundClip]
  );

  const playSoundClip = useCallback(
    (sound: SoundboardClip, shareToRoom: boolean) => {
      if (shareToRoom && activeRoomRef.current) {
        sendWsMessage({ type: 'soundboard:play', soundId: sound.id });
      } else {
        playLocalAudioUrl(sound);
      }
    },
    [playLocalAudioUrl, sendWsMessage]
  );

  // ---------- Social Actions ----------
  const searchSocialUsers = useCallback(
    async (query: string): Promise<PublicUserSummary[]> => {
      const res = await apiFetch(`/api/social/search?q=${encodeURIComponent(query)}`);
      if (!res.ok) return [];
      const data = await readJson(res);
      return Array.isArray(data.users) ? data.users : [];
    },
    [apiFetch]
  );

  const sendFriendRequest = useCallback(
    async (targetUid: string, targetName?: string): Promise<boolean> => {
      const res = await apiFetch('/api/social/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUid }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        pushToast('error', data.error || 'Could not send friend request.');
        return false;
      }
      if (data.request) {
        syncFriendRequestToFirestore(data.request).catch(() => undefined);
      }
      await refreshSocialOverview();
      const displayName = targetName || data.request?.toUsername || targetUid;
      if (data.autoAccepted) {
        pushToast('success', tRef.current('toast.friendAccepted', { name: displayName }));
      } else {
        pushToast('success', tRef.current('toast.friendRequestSent', { name: displayName }));
      }
      return true;
    },
    [apiFetch, pushToast, refreshSocialOverview]
  );

  const respondFriendRequest = useCallback(
    async (requestId: string, action: 'accept' | 'decline'): Promise<boolean> => {
      const res = await apiFetch('/api/social/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ requestId, action }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        pushToast('error', data.error || 'Failed to update friend request.');
        return false;
      }
      if (data.request) {
        syncFriendRequestToFirestore(data.request).catch(() => undefined);
        if (action === 'accept') {
          syncFriendLinkToFirestore({
            uid: data.request.fromUid,
            username: data.request.fromUsername,
            avatarUrl: data.request.fromAvatar,
          }).catch(() => undefined);
          pushToast('success', tRef.current('toast.friendAccepted', { name: data.request.fromUsername }));
        }
      }
      await refreshSocialOverview();
      return true;
    },
    [apiFetch, pushToast, refreshSocialOverview]
  );

  const removeFriend = useCallback(
    async (friendUid: string, friendName?: string) => {
      const res = await apiFetch(`/api/social/friends/${friendUid}`, { method: 'DELETE' });
      if (res.ok) {
        await refreshSocialOverview();
        pushToast('info', tRef.current('toast.friendRemoved', { name: friendName || friendUid }));
      }
    },
    [apiFetch, pushToast, refreshSocialOverview]
  );

  const selectDmThread = useCallback(
    async (threadId: string | null) => {
      setActiveDmThreadId(threadId);
      if (!threadId) return;
      const res = await apiFetch(`/api/social/dm/${threadId}/messages`);
      if (res.ok) {
        const data = await readJson(res);
        setDmMessagesByThread((prev) => ({ ...prev, [threadId]: data.messages || [] }));
        setDmThreads((prev) => prev.map((th) => (th.id === threadId ? { ...th, unreadCount: 0 } : th)));
      }
    },
    [apiFetch]
  );

  const openDmWithUser = useCallback(
    async (targetUid: string, options?: { navigate?: boolean }): Promise<DirectThreadSummary | null> => {
      const res = await apiFetch('/api/social/dm/thread', {
        method: 'POST',
        body: JSON.stringify({ targetUid }),
      });
      const data = await readJson(res);
      if (!res.ok || !data.thread) {
        pushToast('error', data.error || 'Could not open direct messages.');
        return null;
      }
      const thread = data.thread as DirectThreadSummary;
      setDmMessagesByThread((prev) => ({ ...prev, [thread.id]: data.messages || [] }));
      setDmThreads((prev) => {
        const others = prev.filter((t) => t.id !== thread.id);
        return [{ ...thread, unreadCount: 0 }, ...others];
      });
      setActiveDmThreadId(thread.id);
      if (options?.navigate !== false) {
        setSocialTab('dms');
        setActiveSection('social');
      }
      return thread;
    },
    [apiFetch, pushToast]
  );

  const sendDmMessage = useCallback(
    async (threadId: string, content: string): Promise<boolean> => {
      const res = await apiFetch(`/api/social/dm/${threadId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        pushToast('error', data.error || 'Could not send message.');
        return false;
      }
      const dm = data.message as DirectMessageRecord;
      if (dm) {
        setDmMessagesByThread((prev) => {
          const existing = prev[threadId] || [];
          return existing.some((m) => m.id === dm.id) ? prev : { ...prev, [threadId]: [...existing, dm] };
        });
        const thread = dmThreads.find((t) => t.id === threadId);
        if (thread) {
          syncDmMessageToFirestore(threadId, thread.participantIds, dm).catch(() => undefined);
        }
      }
      return true;
    },
    [apiFetch, dmThreads, pushToast]
  );

  const selectGroup = useCallback(
    async (groupId: string | null) => {
      setActiveGroupId(groupId);
      if (!groupId) return;
      const res = await apiFetch(`/api/social/groups/${groupId}/messages`);
      if (res.ok) {
        const data = await readJson(res);
        setGroupMessagesByGroup((prev) => ({ ...prev, [groupId]: data.messages || [] }));
        setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, unreadCount: 0 } : g)));
      }
    },
    [apiFetch]
  );

  const createPrivateGroup = useCallback(
    async (name: string, memberIds: string[]): Promise<GroupChatSummary | null> => {
      const res = await apiFetch('/api/social/groups', {
        method: 'POST',
        body: JSON.stringify({ name, memberIds }),
      });
      const data = await readJson(res);
      if (!res.ok || !data.group) {
        pushToast('error', data.error || 'Could not create private group.');
        return null;
      }
      const created = data.group as GroupChatSummary;
      setGroups((prev) => [created, ...prev.filter((g) => g.id !== created.id)]);
      setGroupMessagesByGroup((prev) => ({ ...prev, [created.id]: data.messages || [] }));
      setActiveGroupId(created.id);
      syncGroupToFirestore(created).catch(() => undefined);
      pushToast('success', tRef.current('toast.groupCreated', { name: created.name }));
      return created;
    },
    [apiFetch, pushToast]
  );

  const inviteUserToGroup = useCallback(
    async (groupId: string, targetUid: string, targetName?: string): Promise<boolean> => {
      const res = await apiFetch(`/api/social/groups/${groupId}/members`, {
        method: 'POST',
        body: JSON.stringify({ targetUid }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        pushToast('error', data.error || 'Could not add user to group.');
        return false;
      }
      if (data.group) {
        setGroups((prev) => prev.map((g) => (g.id === groupId ? data.group : g)));
        syncGroupToFirestore(data.group).catch(() => undefined);
      }
      const gName = data.group?.name || 'Group';
      pushToast('success', tRef.current('toast.memberInvited', { name: targetName || targetUid, group: gName }));
      return true;
    },
    [apiFetch, pushToast]
  );

  const leavePrivateGroup = useCallback(
    async (groupId: string) => {
      const uid = userRef.current?.uid;
      if (!uid) return;
      const res = await apiFetch(`/api/social/groups/${groupId}/members/${uid}`, { method: 'DELETE' });
      if (res.ok) {
        setGroups((prev) => prev.filter((g) => g.id !== groupId));
        if (activeGroupIdRef.current === groupId) setActiveGroupId(null);
      }
    },
    [apiFetch]
  );

  const sendGroupMessage = useCallback(
    async (groupId: string, content: string): Promise<boolean> => {
      const res = await apiFetch(`/api/social/groups/${groupId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        pushToast('error', data.error || 'Could not send group message.');
        return false;
      }
      const gm = data.message as GroupMessageRecord;
      if (gm) {
        setGroupMessagesByGroup((prev) => {
          const existing = prev[groupId] || [];
          return existing.some((m) => m.id === gm.id) ? prev : { ...prev, [groupId]: [...existing, gm] };
        });
        syncGroupMessageToFirestore(groupId, gm).catch(() => undefined);
      }
      return true;
    },
    [apiFetch, pushToast]
  );

  const startGroupCall = useCallback(
    async (groupId: string): Promise<boolean> => {
      const res = await apiFetch(`/api/social/groups/${groupId}/call`, { method: 'POST' });
      const data = await readJson(res);
      if (!res.ok || !data.room) {
        pushToast('error', data.error || 'Could not start group call.');
        return false;
      }
      return joinRoom({ roomId: data.room.id, inviteCode: data.inviteCode });
    },
    [apiFetch, joinRoom, pushToast]
  );

  const joinGroupCall = useCallback(
    async (group: GroupChatSummary): Promise<boolean> => {
      if (!group.activeRoomId) return false;
      return joinRoom({
        roomId: group.activeRoomId,
        inviteCode: group.activeInviteCode || undefined,
      });
    },
    [joinRoom]
  );

  const socialUnreadCount = useMemo(() => {
    const dmUnread = dmThreads.reduce((acc, item) => acc + (item.unreadCount || 0), 0);
    const groupUnread = groups.reduce((acc, item) => acc + (item.unreadCount || 0), 0);
    return dmUnread + groupUnread + incomingRequests.length;
  }, [dmThreads, groups, incomingRequests.length]);

  return (
    <CallFoxyContext.Provider
      value={{
        authReady: authReady && !guestRestoring,
        user,
        firebaseUser,
        token,
        wsStatus,
        activeSection,
        setActiveSection,
        socialTab,
        setSocialTab,
        rooms,
        loadingRooms,
        activeRoom,
        activeRoomInviteCode,
        participants,
        messages,
        bans,
        invitations,
        sounds,
        playingSoundId,
        mutedSoundboardUids,
        toggleMuteUserSoundboard,
        toasts,
        pushToast,
        dismissToast,
        changeLanguage,
        enterAsGuest,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        logout,
        refreshRooms,
        createRoom,
        joinRoom,
        leaveRoom,
        sendChatMessage,
        updateProfile,
        setSoundboardPrefs,
        uploadAvatar,
        refreshSounds,
        uploadSound,
        toggleShareSound,
        deleteSound,
        playSoundClip,
        stopSoundClip,
        sendWsMessage,
        registerSignalListener,
        registerModForceListener,
        apiFetch,
        refreshActiveRoomDetails,
        roomEpoch,
        iceServers,
        friends,
        incomingRequests,
        outgoingRequests,
        dmThreads,
        groups,
        activeDmThreadId,
        dmMessagesByThread,
        activeGroupId,
        groupMessagesByGroup,
        socialUnreadCount,
        refreshSocialOverview,
        searchSocialUsers,
        sendFriendRequest,
        respondFriendRequest,
        removeFriend,
        openDmWithUser,
        selectDmThread,
        sendDmMessage,
        createPrivateGroup,
        inviteUserToGroup,
        leavePrivateGroup,
        selectGroup,
        sendGroupMessage,
        startGroupCall,
        joinGroupCall,
      }}
    >
      {children}
    </CallFoxyContext.Provider>
  );
}
