import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  signInWithGoogleAccount,
  signInWithEmailAccount,
  registerWithEmailAccount,
  signOutFirebase,
  syncFirebaseUserProfile,
} from '../firebase';
import type {
  ChatMessage,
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

export type ActiveNavSection = 'home' | 'browse' | 'create' | 'profile' | 'settings' | 'room';

interface CallFoxyContextValue {
  authReady: boolean;
  user: UserIdentity | null;
  firebaseUser: FirebaseUser | null;
  token: string | null;
  wsStatus: 'disconnected' | 'connecting' | 'connected';
  activeSection: ActiveNavSection;
  setActiveSection: (section: ActiveNavSection) => void;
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
  toasts: ToastItem[];
  pushToast: (tone: ToastItem['tone'], message: string) => void;
  dismissToast: (id: string) => void;
  enterAsGuest: (username: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (email: string, password: string, username: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshRooms: () => Promise<void>;
  createRoom: (payload: Record<string, unknown>) => Promise<RoomSummary | null>;
  joinRoom: (options: { roomId?: string; passcode?: string; inviteCode?: string }) => Promise<boolean>;
  leaveRoom: () => void;
  sendChatMessage: (content: string) => void;
  updateProfile: (patch: Partial<UserIdentity>) => Promise<UserIdentity | null>;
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
}

const CallFoxyContext = createContext<CallFoxyContextValue | null>(null);

export function useCallFoxy() {
  const ctx = useContext(CallFoxyContext);
  if (!ctx) throw new Error('useCallFoxy must be used inside CallFoxyProvider');
  return ctx;
}

export function CallFoxyProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserIdentity | null>(null);

  const [activeSection, setActiveSection] = useState<ActiveNavSection>('home');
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
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;
  const userRef = useRef<UserIdentity | null>(null);
  userRef.current = user;
  const activeRoomRef = useRef<RoomSummary | null>(null);
  activeRoomRef.current = activeRoom;

  const wsRef = useRef<WebSocket | null>(null);
  const signalListenersRef = useRef<Set<(event: { type: string; fromUid?: string; payload?: unknown }) => void>>(new Set());
  const modListenersRef = useRef<Set<(event: { action: 'mute' | 'disable-cam'; by: string }) => void>>(new Set());
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  const pushToast = useCallback((tone: ToastItem['tone'], message: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-4), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const apiFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(path, { ...init, headers });
  }, []);

  // Soundboard audio playback helper
  const playLocalAudioUrl = useCallback((sound: SoundboardClip) => {
    const curUser = userRef.current;
    if (curUser?.soundboardMuted) return;

    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current = null;
    }
    const audio = new Audio(sound.fileUrl);
    audio.volume = curUser?.soundboardVolume ?? 0.8;
    audioPlayerRef.current = audio;
    setPlayingSoundId(sound.id);
    audio.onended = () => {
      setPlayingSoundId(null);
      audioPlayerRef.current = null;
    };
    audio.onerror = () => {
      setPlayingSoundId(null);
      audioPlayerRef.current = null;
    };
    audio.play().catch(() => {
      setPlayingSoundId(null);
    });
  }, []);

  const stopSoundClip = useCallback(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
      audioPlayerRef.current = null;
    }
    setPlayingSoundId(null);
  }, []);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        try {
          const idToken = await fbUser.getIdToken();
          // If upgrading from active guest session, migrate guest data first
          if (guestToken) {
            const upgradeRes = await fetch('/api/auth/upgrade', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${idToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ guestToken }),
            });
            setGuestToken(null);
            if (upgradeRes.ok) {
              const data = await upgradeRes.json();
              setToken(idToken);
              setUser(data.profile);
              await syncFirebaseUserProfile(data.profile).catch(() => undefined);
              pushToast('success', 'Guest profile upgraded to your permanent CallFoxy account.');
              setAuthReady(true);
              return;
            }
          }

          setToken(idToken);
          const profileRes = await fetch('/api/profiles/me', {
            headers: { Authorization: `Bearer ${idToken}` },
          });
          if (profileRes.ok) {
            const data = await profileRes.json();
            setUser(data.profile);
            await syncFirebaseUserProfile(data.profile).catch(() => undefined);
          }
        } catch (err) {
          console.error('Auth initialization error:', err);
        }
      } else if (!guestToken) {
        setToken(null);
        setUser(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [guestToken, pushToast]);

  // Periodically refresh Firebase ID token before 1h expiry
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
  useEffect(() => {
    if (!token) {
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
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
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

        const t = msg.type as string;
        if (t === 'auth:ok') {
          setWsStatus('connected');
          if (activeRoomRef.current) {
            ws.send(JSON.stringify({ type: 'room:join', roomId: activeRoomRef.current.id }));
          }
        } else if (t === 'room:joined') {
          if (msg.room) setActiveRoom(msg.room as RoomSummary);
          if (Array.isArray(msg.participants)) setParticipants(msg.participants as RoomParticipantState[]);
          if (Array.isArray(msg.messages)) setMessages(msg.messages as ChatMessage[]);
        } else if (t === 'room:participant-joined') {
          const p = msg.participant as RoomParticipantState;
          if (p) {
            setParticipants((prev) => {
              const filtered = prev.filter((x) => x.uid !== p.uid);
              return [...filtered, p];
            });
          }
          if (typeof msg.participantCount === 'number') {
            setActiveRoom((prev) => (prev ? { ...prev, participantCount: msg.participantCount as number } : prev));
          }
        } else if (t === 'room:participant-left') {
          const uid = msg.uid as string;
          setParticipants((prev) => prev.filter((x) => x.uid !== uid));
          if (typeof msg.participantCount === 'number') {
            setActiveRoom((prev) => (prev ? { ...prev, participantCount: msg.participantCount as number } : prev));
          }
        } else if (t === 'room:participant-updated') {
          const p = msg.participant as RoomParticipantState;
          if (p) {
            setParticipants((prev) => prev.map((x) => (x.uid === p.uid ? p : x)));
          }
        } else if (t === 'chat:message') {
          const message = msg.message as ChatMessage;
          if (message) {
            setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
          }
        } else if (t === 'soundboard:triggered') {
          const sound = msg.sound as SoundboardClip;
          const triggeredBy = msg.triggeredBy as string;
          if (sound) {
            playLocalAudioUrl(sound);
            if (msg.triggeredByUid !== userRef.current?.uid) {
              pushToast('info', `${triggeredBy} played "${sound.title}"`);
            }
          }
        } else if (t === 'soundboard:error' || t === 'chat:error' || t === 'room:error') {
          pushToast('error', String(msg.error || 'Action failed.'));
        } else if (t === 'room:updated') {
          if (msg.room) {
            const updated = msg.room as RoomSummary;
            setActiveRoom(updated);
            setRooms((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
          }
        } else if (t === 'room:closed' || t === 'room:kicked' || t === 'room:banned') {
          pushToast('warning', String(msg.reason || 'Disconnected from room.'));
          setActiveRoom(null);
          setParticipants([]);
          setMessages([]);
          setActiveSection('browse');
        } else if (t === 'mod:force-media') {
          const action = msg.action as 'mute' | 'disable-cam';
          const by = String(msg.by || 'Host');
          pushToast('warning', action === 'mute' ? `Muted by host (${by}).` : `Camera disabled by host (${by}).`);
          for (const listener of modListenersRef.current) {
            listener({ action, by });
          }
        } else if (t === 'webrtc:offer' || t === 'webrtc:answer' || t === 'webrtc:ice-candidate') {
          for (const listener of signalListenersRef.current) {
            listener({
              type: t,
              fromUid: msg.fromUid as string,
              payload: msg.payload,
            });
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
  }, [playLocalAudioUrl, pushToast, token]);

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
        const data = await res.json();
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
      const data = await res.json();
      setSounds(data.sounds || []);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (token) {
      refreshRooms();
      refreshSounds();
    }
  }, [refreshRooms, refreshSounds, token]);

  const enterAsGuest = useCallback(
    async (username: string) => {
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not start guest session.');
      }
      setGuestToken(data.token);
      setToken(data.token);
      setUser(data.profile);
      pushToast('success', `Entered CallFoxy as guest "${data.profile.username}".`);
    },
    [pushToast]
  );

  const loginWithGoogle = useCallback(async () => {
    await signInWithGoogleAccount();
  }, []);

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAccount(email, password);
  }, []);

  const registerWithEmail = useCallback(async (email: string, password: string, username: string) => {
    await registerWithEmailAccount(email, password, username);
  }, []);

  const logout = useCallback(async () => {
    if (activeRoomRef.current) {
      sendWsMessage({ type: 'room:leave' });
    }
    stopSoundClip();
    setActiveRoom(null);
    setParticipants([]);
    setMessages([]);
    setGuestToken(null);
    setToken(null);
    setUser(null);
    setActiveSection('home');
    if (firebaseUser) {
      await signOutFirebase();
    }
    pushToast('info', 'Signed out of CallFoxy.');
  }, [firebaseUser, pushToast, sendWsMessage, stopSoundClip]);

  const createRoom = useCallback(
    async (payload: Record<string, unknown>): Promise<RoomSummary | null> => {
      const res = await apiFetch('/api/rooms', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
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
      const data = await res.json();
      if (!res.ok) {
        pushToast('error', data.error || 'Unable to join room.');
        return false;
      }
      const room = data.room as RoomSummary;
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
      const data = await res.json();
      setActiveRoom(data.room);
      if (data.inviteCode) setActiveRoomInviteCode(data.inviteCode);
      if (data.invitations) setInvitations(data.invitations);
      if (data.bans) setBans(data.bans);
    }
  }, [apiFetch]);

  const leaveRoom = useCallback(() => {
    sendWsMessage({ type: 'room:leave' });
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
    async (patch: Partial<UserIdentity>): Promise<UserIdentity | null> => {
      const res = await apiFetch('/api/profiles/me', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast('error', data.error || 'Could not update profile.');
        return null;
      }
      setUser(data.profile);
      await syncFirebaseUserProfile(data.profile).catch(() => undefined);
      pushToast('success', 'Profile saved.');
      return data.profile;
    },
    [apiFetch, pushToast]
  );

  const uploadAvatar = useCallback(
    async (file: File): Promise<string | null> => {
      if (file.size > 1.5 * 1024 * 1024) {
        pushToast('error', 'Avatar image must be smaller than 1.5 MB.');
        return null;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await apiFetch('/api/uploads/avatar', {
        method: 'POST',
        body: JSON.stringify({ dataBase64: dataUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast('error', data.error || 'Avatar upload failed.');
        return null;
      }
      setUser(data.profile);
      await syncFirebaseUserProfile(data.profile).catch(() => undefined);
      pushToast('success', 'Profile picture updated.');
      return data.avatarUrl;
    },
    [apiFetch, pushToast]
  );

  const uploadSound = useCallback(
    async (
      file: File,
      meta: { title: string; category: string; isShared: boolean }
    ): Promise<SoundboardClip | null> => {
      if (file.size > 3 * 1024 * 1024) {
        pushToast('error', 'Audio file exceeds 3 MB limit.');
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
      const data = await res.json();
      if (!res.ok) {
        pushToast('error', data.error || 'Could not upload audio clip.');
        return null;
      }
      const clip = data.sound as SoundboardClip;
      setSounds((prev) => [clip, ...prev]);
      pushToast('success', `Uploaded "${clip.title}" (not auto-played).`);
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
        const data = await res.json();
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

  return (
    <CallFoxyContext.Provider
      value={{
        authReady,
        user,
        firebaseUser,
        token,
        wsStatus,
        activeSection,
        setActiveSection,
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
        toasts,
        pushToast,
        dismissToast,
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
      }}
    >
      {children}
    </CallFoxyContext.Provider>
  );
}
