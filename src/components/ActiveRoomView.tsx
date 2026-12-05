import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  Crown,
  KeyRound,
  Lock,
  Maximize2,
  Minimize2,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  MoreVertical,
  Music2,
  PhoneOff,
  Plus,
  Send,
  Settings2,
  Sliders,
  Trash2,
  UserMinus,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
import { useLanguage } from '../hooks/useLanguage';
import { useWebRTC } from '../hooks/useWebRTC';
import { SoundboardPanel } from './SoundboardPanel';
import { EffectsPanel } from './EffectsPanel';
import { ConfirmDialog } from './ConfirmDialog';
import {
  GroupInviteModal,
  ParticipantContextMenu,
  type ParticipantFriendStatus,
} from './ParticipantContextMenu';
import { syncMessageToFirestore, syncRoomToFirestore, deleteRoomFromFirestore } from '../firebase';
import type { RoomParticipantState } from '../types/callfoxy';
import type { RoomTheme } from '../utils/validation';

const DEFAULT_AVATAR = '/src/assets/images/avatar_fox_orange_1796410113166.jpg';
const AUTOPLAY_BLOCKED_EVENT = 'callfoxy:autoplay-blocked';

function playMediaElement(el: HTMLMediaElement) {
  el.play().catch((err: unknown) => {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError') {
      window.dispatchEvent(new Event(AUTOPLAY_BLOCKED_EVENT));
    }
  });
}

function StreamVideo({
  stream,
  muted = true,
  className = '',
}: {
  stream: MediaStream | null;
  muted?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = muted;
    if (muted) el.setAttribute('muted', '');
    el.srcObject = stream;
    if (stream) playMediaElement(el);
  }, [stream, muted]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

function StreamAudio({
  stream,
  kind,
  muted = false,
  volume = 1,
}: {
  stream: MediaStream | null;
  kind?: 'media' | 'screen';
  muted?: boolean;
  volume?: number;
}) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    el.muted = muted;
    el.volume = muted ? 0 : Math.max(0, Math.min(1, volume));
    if (stream) playMediaElement(el);
  }, [stream, muted, volume]);
  return <audio ref={ref} autoPlay playsInline data-peer-audio={kind} className="hidden" />;
}

function AvatarImg({ src, alt, className }: { src?: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <img
      src={!src || failed ? DEFAULT_AVATAR : src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function toggleFullscreen(container: HTMLElement | null) {
  if (!container) return;
  const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
  const current = document.fullscreenElement || doc.webkitFullscreenElement;
  if (current) {
    if (document.exitFullscreen) document.exitFullscreen().catch(() => undefined);
    else doc.webkitExitFullscreen?.();
    return;
  }
  const el = container as HTMLElement & { webkitRequestFullscreen?: () => void };
  if (el.requestFullscreen) {
    el.requestFullscreen()
      .then(() => {
        const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        orientation?.lock?.('landscape').catch(() => undefined);
      })
      .catch(() => undefined);
    return;
  }
  if (el.webkitRequestFullscreen) {
    el.webkitRequestFullscreen();
    return;
  }
  const video = container.querySelector('video') as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
  video?.webkitEnterFullscreen?.();
}

function useIsFullscreen(): Element | null {
  const [el, setEl] = useState<Element | null>(null);
  useEffect(() => {
    const update = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element };
      setEl(document.fullscreenElement || doc.webkitFullscreenElement || null);
    };
    document.addEventListener('fullscreenchange', update);
    document.addEventListener('webkitfullscreenchange', update);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      document.removeEventListener('webkitfullscreenchange', update);
    };
  }, []);
  return el;
}

const EMOJI_SHORTCUTS = ['👋', '🔥', '🎧', '🎉', '👍', '😂'];

interface ScreenTileItem {
  key: string;
  ownerUid: string;
  username: string;
  hasAudio: boolean;
  stream: MediaStream | null;
  isLocal: boolean;
}

export function ActiveRoomView() {
  const {
    user,
    firebaseUser,
    wsStatus,
    activeRoom,
    activeRoomInviteCode,
    participants,
    messages,
    bans,
    invitations,
    leaveRoom,
    sendChatMessage,
    sendWsMessage,
    registerSignalListener,
    registerModForceListener,
    pushToast,
    apiFetch,
    refreshActiveRoomDetails,
    roomEpoch,
    iceServers,
    friends,
    incomingRequests,
    outgoingRequests,
    groups,
    mutedSoundboardUids,
    toggleMuteUserSoundboard,
    sendFriendRequest,
    respondFriendRequest,
    openDmWithUser,
    createPrivateGroup,
    inviteUserToGroup,
  } = useCallFoxy();
  const { t } = useLanguage();

  const fullscreenEl = useIsFullscreen();
  const [audioBlocked, setAudioBlocked] = useState(false);
  useEffect(() => {
    const onBlocked = () => setAudioBlocked(true);
    window.addEventListener(AUTOPLAY_BLOCKED_EVENT, onBlocked);
    return () => window.removeEventListener(AUTOPLAY_BLOCKED_EVENT, onBlocked);
  }, []);
  const unlockAudio = () => {
    document.querySelectorAll<HTMLMediaElement>('audio[data-peer-audio], video').forEach((el) => {
      el.play().catch(() => undefined);
    });
    setAudioBlocked(false);
  };

  const [rightTab, setRightTab] = useState<'chat' | 'soundboard' | 'effects'>('chat');
  const [mobilePanel, setMobilePanel] = useState<'stage' | 'participants' | 'drawer'>('stage');
  const [chatText, setChatText] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [dismissDesktopShareHint, setDismissDesktopShareHint] = useState(false);

  // Context Menu & Group Invite Modal
  const [contextMenu, setContextMenu] = useState<{
    participant: RoomParticipantState;
    x: number;
    y: number;
  } | null>(null);
  const [groupInviteTarget, setGroupInviteTarget] = useState<RoomParticipantState | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  // Confirmations
  const [banTarget, setBanTarget] = useState<{ uid: string; username: string } | null>(null);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState(false);

  // Host Room Settings Form
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPublic, setEditPublic] = useState(true);
  const [editMax, setEditMax] = useState(6);
  const [editTheme, setEditTheme] = useState<RoomTheme>('ember');
  const [editPasscode, setEditPasscode] = useState('');
  const [editAllowScreen, setEditAllowScreen] = useState(true);
  const [editAllowSound, setEditAllowSound] = useState(true);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const webrtc = useWebRTC({
    localUid: user?.uid || null,
    roomId: activeRoom?.id || null,
    participants,
    allowScreenShare: activeRoom?.allowScreenShare ?? true,
    preferredAudioInput: user?.preferredAudioInput,
    preferredVideoInput: user?.preferredVideoInput,
    sendSignal: sendWsMessage,
    onError: (msg) => pushToast('error', msg),
    iceServers,
    sessionEpoch: roomEpoch,
  });

  const { handleSignalingEvent, toggleMic, toggleCam } = webrtc;

  useEffect(() => {
    return registerSignalListener((event) => {
      handleSignalingEvent(event);
    });
  }, [registerSignalListener, handleSignalingEvent]);

  useEffect(() => {
    return registerModForceListener((event) => {
      if (event.action === 'mute') {
        toggleMic(true);
      } else if (event.action === 'disable-cam') {
        toggleCam(true);
      }
    });
  }, [registerModForceListener, toggleMic, toggleCam]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (activeRoom) {
      setEditName(activeRoom.name);
      setEditDesc(activeRoom.description);
      setEditPublic(activeRoom.isPublic);
      setEditMax(activeRoom.maxParticipants);
      setEditTheme(activeRoom.theme);
      setEditAllowScreen(activeRoom.allowScreenShare);
      setEditAllowSound(activeRoom.allowSoundboard);
      setEditPasscode('');
    }
  }, [activeRoom]);

  // Clear context menu if participant leaves
  useEffect(() => {
    if (!contextMenu) return;
    if (!participants.some((p) => p.uid === contextMenu.participant.uid)) {
      setContextMenu(null);
    }
  }, [contextMenu, participants]);

  // Virtual Screen-Share Participant Tiles (local + every sharing remote peer)
  const screenTiles = useMemo<ScreenTileItem[]>(() => {
    const list: ScreenTileItem[] = [];
    if (user && webrtc.screenSharing && webrtc.localScreenStream) {
      list.push({
        key: `screen-${user.uid}`,
        ownerUid: user.uid,
        username: user.username,
        hasAudio: webrtc.screenHasAudio,
        stream: webrtc.localScreenStream,
        isLocal: true,
      });
    }
    for (const p of participants) {
      if (p.uid !== user?.uid && p.screenSharing) {
        const entry = webrtc.peerEntries[p.uid];
        list.push({
          key: `screen-${p.uid}`,
          ownerUid: p.uid,
          username: p.username,
          hasAudio: p.screenHasAudio,
          stream: entry?.screenStream || null,
          isLocal: false,
        });
      }
    }
    return list;
  }, [participants, user, webrtc.localScreenStream, webrtc.peerEntries, webrtc.screenHasAudio, webrtc.screenSharing]);

  if (!activeRoom || !user) return null;

  const isHost = activeRoom.hostId === user.uid;
  const totalStageTiles = participants.length + screenTiles.length;
  const supportsScreenShare =
    typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const openParticipantMenu = (participant: RoomParticipantState, x: number, y: number) => {
    if (participant.uid === user.uid) return;
    setContextMenu({ participant, x, y });
  };

  const getFriendStatus = (uid: string): { status: ParticipantFriendStatus; incomingRequestId?: string } => {
    if (friends.some((f) => f.uid === uid)) return { status: 'friends' };
    if (outgoingRequests.some((r) => r.toUid === uid && r.status === 'pending')) {
      return { status: 'outgoing' };
    }
    const incoming = incomingRequests.find((r) => r.fromUid === uid && r.status === 'pending');
    if (incoming) return { status: 'incoming', incomingRequestId: incoming.id };
    return { status: 'none' };
  };

  const handleLeave = () => {
    webrtc.cleanupAllMedia();
    leaveRoom();
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    sendChatMessage(chatText.trim());
    if (firebaseUser) {
      syncMessageToFirestore(activeRoom.id, user.username, chatText.trim()).catch(() => undefined);
    }
    setChatText('');
  };

  const copyInviteCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      pushToast('success', `${t('common.copied')}: ${code}`);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      pushToast('info', code);
    }
  };

  const handleGenerateInvite = async () => {
    const res = await apiFetch(`/api/rooms/${activeRoom.id}/invitations`, { method: 'POST' });
    if (res.ok) {
      await refreshActiveRoomDetails();
      pushToast('success', t('room.generateCode'));
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    const res = await apiFetch(`/api/rooms/${activeRoom.id}/invitations/${inviteId}`, { method: 'DELETE' });
    if (res.ok) {
      await refreshActiveRoomDetails();
    }
  };

  const handleModMedia = async (targetUid: string, action: 'mute' | 'disable-cam') => {
    const res = await apiFetch(`/api/rooms/${activeRoom.id}/moderate-media`, {
      method: 'POST',
      body: JSON.stringify({ targetUid, action }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      pushToast('error', data.error || 'Moderation failed.');
    }
  };

  const handleKick = async (targetUid: string, username: string) => {
    const res = await apiFetch(`/api/rooms/${activeRoom.id}/kick`, {
      method: 'POST',
      body: JSON.stringify({ targetUid }),
    });
    if (res.ok) {
      pushToast('info', `${username}`);
    }
  };

  const handleConfirmBan = async () => {
    if (!banTarget) return;
    const res = await apiFetch(`/api/rooms/${activeRoom.id}/ban`, {
      method: 'POST',
      body: JSON.stringify({ targetUid: banTarget.uid, username: banTarget.username, reason: 'Banned by host' }),
    });
    setBanTarget(null);
    if (res.ok) {
      await refreshActiveRoomDetails();
    }
  };

  const handleUnban = async (targetUid: string) => {
    const res = await apiFetch(`/api/rooms/${activeRoom.id}/bans/${targetUid}`, { method: 'DELETE' });
    if (res.ok) {
      await refreshActiveRoomDetails();
    }
  };

  const handleSaveHostSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch(`/api/rooms/${activeRoom.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: editName.trim(),
        description: editDesc.trim(),
        isPublic: editPublic,
        maxParticipants: editMax,
        theme: editTheme,
        passcode: editPasscode.trim() || undefined,
        allowScreenShare: editAllowScreen,
        allowSoundboard: editAllowSound,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast('error', data.error || 'Failed to update room.');
      return;
    }
    if (firebaseUser && data.room) {
      syncRoomToFirestore(data.room).catch(() => undefined);
    }
    setHostModalOpen(false);
    pushToast('success', t('toast.profileSaved'));
  };

  const handleClearPasscode = async () => {
    await apiFetch(`/api/rooms/${activeRoom.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ clearPasscode: true }),
    });
  };

  const handleDeleteRoom = async () => {
    setConfirmDeleteRoom(false);
    const roomId = activeRoom.id;
    const res = await apiFetch(`/api/rooms/${roomId}`, { method: 'DELETE' });
    if (res.ok) {
      if (firebaseUser) {
        deleteRoomFromFirestore(roomId).catch(() => undefined);
      }
      webrtc.cleanupAllMedia();
      leaveRoom();
    }
  };

  const themeLine =
    activeRoom.theme === 'aurora'
      ? 'from-fuchsia-500 to-violet-500'
      : activeRoom.theme === 'midnight'
        ? 'from-blue-500 to-indigo-600'
        : activeRoom.theme === 'crimson'
          ? 'from-rose-500 to-orange-500'
          : 'from-[#FF6B2C] via-[#EC4899] to-[#8B5CF6]';

  const contextMenuFriendInfo = contextMenu ? getFriendStatus(contextMenu.participant.uid) : null;
  const contextMenuPeerPref = contextMenu ? webrtc.peerAudioPrefs[contextMenu.participant.uid] : undefined;

  return (
    <div className="h-[calc(100dvh-4rem)] bg-[#0B0C10] flex flex-col overflow-hidden">
      {/* Room Header Bar */}
      <div className={`h-1 w-full bg-gradient-to-r ${themeLine} shrink-0`} />
      <div className="bg-[#13151C] border-b border-white/8 px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-sm sm:text-lg font-bold text-white truncate">
                {activeRoom.name}
              </h1>
              {activeRoom.hasPasscode && (
                <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-label="Passcode protected" />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 text-[11px] sm:text-xs text-zinc-400">
              <span>{activeRoom.isPublic ? t('common.public') : t('common.private')}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {t('room.participantsCount', { count: participants.length, max: activeRoom.maxParticipants })}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                {wsStatus === 'connected' ? (
                  <>
                    <Wifi className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-300">{t('room.connected')}</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3 h-3 text-amber-400" />
                    <span className="text-amber-300">{wsStatus}</span>
                  </>
                )}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isHost) refreshActiveRoomDetails();
              setInviteOpen(true);
            }}
            className="min-h-9 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5 text-orange-400" />
            <span className="hidden sm:inline">{t('room.invite')}</span>
          </button>

          {isHost && (
            <button
              type="button"
              onClick={() => {
                refreshActiveRoomDetails();
                setHostModalOpen(true);
              }}
              className="min-h-9 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5 text-pink-400" />
              <span className="hidden sm:inline">{t('room.hostControls')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleLeave}
            className="min-h-9 px-2.5 sm:px-3 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/30 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>{t('room.leave')}</span>
          </button>
        </div>
      </div>

      {/* Mobile View Switcher */}
      <div className="lg:hidden bg-[#13151C] border-b border-white/8 px-3 py-1.5 grid grid-cols-3 gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setMobilePanel('stage')}
          className={`min-h-9 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            mobilePanel === 'stage' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400'
          }`}
        >
          {t('room.tabStage')}
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('participants')}
          className={`min-h-9 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            mobilePanel === 'participants' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400'
          }`}
        >
          {t('room.tabPeople', { count: participants.length })}
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('drawer')}
          className={`min-h-9 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            mobilePanel === 'drawer' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400'
          }`}
        >
          {t('room.tabTools')}
        </button>
      </div>

      {/* Main 3-Column Discord-Inspired Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left: Participant Sidebar */}
        <aside
          aria-label="Room participants"
          className={`${
            mobilePanel === 'participants' ? 'flex' : 'hidden lg:flex'
          } lg:col-span-3 bg-[#13151C] border-r border-white/8 flex-col min-h-0`}
        >
          <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-300 flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-orange-400" />
              {t('room.participantsHeader', { count: participants.length })}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {participants.map((p) => {
              const isSelf = p.uid === user.uid;
              const peer = webrtc.peerEntries[p.uid];
              const retryCount = webrtc.reconnectingPeers[p.uid];
              const peerAudioPref = webrtc.peerAudioPrefs[p.uid];
              const isLocallyMuted = Boolean(peerAudioPref?.muted);
              const isSbMuted = Boolean(mutedSoundboardUids[p.uid]);
              const connLabel = isSelf
                ? t('room.connLocal')
                : retryCount
                  ? t('room.connReconnecting', { count: retryCount })
                  : peer?.connectionState === 'connected'
                    ? t('room.connConnected')
                    : peer?.connectionState === 'failed'
                      ? t('room.connFailed')
                      : t('room.connConnecting');

              return (
                <div
                  key={p.uid}
                  onContextMenu={(e) => {
                    if (isSelf) return;
                    e.preventDefault();
                    openParticipantMenu(p, e.clientX, e.clientY);
                  }}
                  onTouchStart={(e) => {
                    if (isSelf || e.touches.length !== 1) return;
                    const touch = e.touches[0];
                    clearLongPress();
                    longPressTimerRef.current = window.setTimeout(() => {
                      openParticipantMenu(p, touch.clientX, touch.clientY);
                    }, 500);
                  }}
                  onTouchMove={clearLongPress}
                  onTouchEnd={clearLongPress}
                  className={`p-2.5 rounded-xl bg-[#1A1D26] border transition-colors space-y-2 ${
                    p.speaking ? 'border-emerald-500/60' : 'border-white/6'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AvatarImg
                        src={p.avatarUrl}
                        alt={`${p.username} avatar`}
                        className="w-8 h-8 rounded-lg object-cover shrink-0 border border-white/10"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-white truncate">
                            {p.username}
                          </span>
                          {p.isHost && (
                            <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-label="Room host" />
                          )}
                          {(isLocallyMuted || isSbMuted) && (
                            <VolumeX
                              className="w-3.5 h-3.5 text-rose-400 shrink-0"
                              aria-label={t('room.locallyMuted')}
                            />
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {p.isGuest ? t('common.guest') : t('common.member')} · {connLabel}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {p.micMuted ? (
                        <MicOff className="w-3.5 h-3.5 text-rose-400" aria-label="Microphone muted" />
                      ) : (
                        <Mic className="w-3.5 h-3.5 text-emerald-400" aria-label="Microphone active" />
                      )}
                      {p.camEnabled ? (
                        <Video className="w-3.5 h-3.5 text-emerald-400" aria-label="Camera on" />
                      ) : (
                        <VideoOff className="w-3.5 h-3.5 text-zinc-500" aria-label="Camera off" />
                      )}
                      {p.screenSharing && (
                        <Monitor className="w-3.5 h-3.5 text-orange-400" aria-label="Sharing screen" />
                      )}
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            openParticipantMenu(p, rect.left, rect.bottom + 6);
                          }}
                          aria-label={t('ctx.openMenu', { name: p.username })}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Host Moderation Actions */}
                  {isHost && !isSelf && (
                    <div className="flex items-center justify-end gap-1 pt-1 border-t border-white/6">
                      <button
                        type="button"
                        onClick={() => handleModMedia(p.uid, 'mute')}
                        title={`${t('room.muteBtn')} ${p.username}`}
                        aria-label={`Mute ${p.username}`}
                        className="px-2 py-1 rounded-md bg-[#0B0C10] hover:bg-white/10 text-[11px] text-zinc-300 cursor-pointer"
                      >
                        {t('room.muteBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModMedia(p.uid, 'disable-cam')}
                        title={`${t('room.camOffBtn')} ${p.username}`}
                        aria-label={`Disable camera for ${p.username}`}
                        className="px-2 py-1 rounded-md bg-[#0B0C10] hover:bg-white/10 text-[11px] text-zinc-300 cursor-pointer"
                      >
                        {t('room.camOffBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleKick(p.uid, p.username)}
                        aria-label={`Kick ${p.username}`}
                        className="p-1.5 rounded-md bg-[#0B0C10] hover:bg-amber-500/20 text-amber-300 cursor-pointer"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setBanTarget({ uid: p.uid, username: p.username })}
                        aria-label={`Ban ${p.username}`}
                        className="p-1.5 rounded-md bg-[#0B0C10] hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Center: Unified Voice / Video / Virtual Screen-Share Stage */}
        <section
          aria-label="Voice and video stage"
          className={`${
            mobilePanel === 'stage' ? 'flex' : 'hidden lg:flex'
          } lg:col-span-5 flex-col min-h-0 bg-[#0B0C10]`}
        >
          {/* Remote WebRTC Audio Players with per-user mute & volume */}
          {Object.values(webrtc.peerEntries).map((entry) => {
            const pref = webrtc.peerAudioPrefs[entry.peerId];
            return (
              <React.Fragment key={`audio-${entry.peerId}`}>
                <StreamAudio
                  stream={entry.mediaStream}
                  kind="media"
                  muted={Boolean(pref?.muted)}
                  volume={pref?.volume ?? 1}
                />
                {entry.screenStream && entry.screenStream.getAudioTracks().length > 0 && (
                  <StreamAudio
                    stream={entry.screenStream}
                    kind="screen"
                    muted={Boolean(pref?.muted)}
                    volume={pref?.volume ?? 1}
                  />
                )}
              </React.Fragment>
            );
          })}

          <div
            className={`flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 flex flex-col gap-3 ${
              totalStageTiles <= 1 ? 'justify-center' : ''
            }`}
          >
            {audioBlocked && (
              <button
                type="button"
                onClick={unlockAudio}
                className="self-center px-4 py-2.5 rounded-xl callfoxy-gradient text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shadow-lg animate-pulse"
              >
                <Volume2 className="w-4 h-4" />
                <span>{t('room.tapEnableAudio')}</span>
              </button>
            )}

            {/* Unified Participant + Virtual Screen Share Grid */}
            <div
              className={`grid gap-3 w-full ${
                totalStageTiles <= 1
                  ? 'grid-cols-1 max-w-xl mx-auto'
                  : totalStageTiles <= 4
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'
              }`}
            >
              {/* Virtual Screen-Share Participant Cards */}
              {screenTiles.map((tile) => {
                const tileTitle = t('room.screenTileTitle', { name: tile.username });
                return (
                  <div
                    key={tile.key}
                    data-screen-tile={tile.ownerUid}
                    onDoubleClick={(e) => toggleFullscreen(e.currentTarget)}
                    className="cf-fs group relative rounded-2xl overflow-hidden bg-black border border-orange-500/45 aspect-video flex flex-col justify-center"
                  >
                    {/* Top Screen Header */}
                    <div className="absolute inset-x-0 top-0 z-10 px-3 py-2 bg-gradient-to-b from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Monitor className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                        <span className="text-xs font-semibold text-white truncate">{tileTitle}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFullscreen(e.currentTarget.closest('.cf-fs'));
                        }}
                        aria-label={fullscreenEl ? t('room.exitFullscreen') : `${t('room.fullscreen')} ${tileTitle}`}
                        title={fullscreenEl ? t('room.exitFullscreen') : t('room.fullscreen')}
                        className="min-h-8 min-w-8 px-2.5 py-1 rounded-lg bg-black/70 hover:bg-black/90 border border-white/15 text-[11px] font-medium text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        {fullscreenEl ? (
                          <>
                            <Minimize2 className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">{t('room.exitFullscreen')}</span>
                          </>
                        ) : (
                          <>
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">{t('room.fullscreen')}</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="cf-fs-media w-full h-full flex items-center justify-center bg-black">
                      {tile.stream ? (
                        <StreamVideo
                          stream={tile.stream}
                          muted={true}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-2 text-center p-4">
                          <Monitor className="w-8 h-8 text-orange-400 animate-pulse" />
                          <p className="text-xs font-medium text-zinc-300">{t('room.screenConnecting')}</p>
                        </div>
                      )}
                    </div>

                    <div className="absolute inset-x-0 bottom-0 px-3 py-2 bg-gradient-to-t from-black/85 via-black/40 to-transparent flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-orange-200 truncate">{tileTitle}</span>
                      <span className="text-[10px] text-zinc-300 shrink-0">
                        {tile.hasAudio ? t('room.screenWithAudio') : t('room.screenVideoOnly')}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Regular Participant Tiles */}
              {participants.map((p) => {
                const isSelf = p.uid === user.uid;
                const peerEntry = webrtc.peerEntries[p.uid];
                const videoStream = isSelf ? webrtc.localCamStream : peerEntry?.mediaStream || null;
                const hasLiveVideo = isSelf
                  ? Boolean(webrtc.camEnabled && webrtc.localCamStream)
                  : Boolean(p.camEnabled && peerEntry?.mediaStream && peerEntry.mediaStream.getVideoTracks().length > 0);
                const isLocallyMuted = !isSelf && Boolean(webrtc.peerAudioPrefs[p.uid]?.muted);

                return (
                  <div
                    key={p.uid}
                    data-participant-tile={p.uid}
                    onContextMenu={(e) => {
                      if (isSelf) return;
                      e.preventDefault();
                      openParticipantMenu(p, e.clientX, e.clientY);
                    }}
                    onTouchStart={(e) => {
                      if (isSelf || e.touches.length !== 1) return;
                      const touch = e.touches[0];
                      clearLongPress();
                      longPressTimerRef.current = window.setTimeout(() => {
                        openParticipantMenu(p, touch.clientX, touch.clientY);
                      }, 500);
                    }}
                    onTouchMove={clearLongPress}
                    onTouchEnd={clearLongPress}
                    onDoubleClick={(e) => hasLiveVideo && toggleFullscreen(e.currentTarget)}
                    className={`cf-fs group relative rounded-2xl overflow-hidden bg-[#13151C] border aspect-video flex items-center justify-center ${
                      p.speaking ? 'border-emerald-500' : 'border-white/8'
                    }`}
                  >
                    {/* Top-right Controls (Fullscreen + 3-dots Context Menu) */}
                    <div className="absolute top-2 right-2 z-10 flex items-center gap-1.5">
                      {hasLiveVideo && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFullscreen(e.currentTarget.closest('.cf-fs'));
                          }}
                          aria-label={`${t('room.fullscreen')} ${p.username}`}
                          title={t('room.fullscreen')}
                          className="min-h-8 min-w-8 p-1.5 rounded-lg bg-black/60 hover:bg-black/85 text-white opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer flex items-center justify-center"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {!isSelf && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            openParticipantMenu(p, rect.left - 180, rect.bottom + 6);
                          }}
                          aria-label={t('ctx.openMenu', { name: p.username })}
                          title={t('ctx.openMenu', { name: p.username })}
                          className="min-h-8 min-w-8 p-1.5 rounded-lg bg-black/65 hover:bg-black/90 border border-white/10 text-white opacity-100 sm:opacity-75 sm:group-hover:opacity-100 transition-opacity cursor-pointer flex items-center justify-center"
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {hasLiveVideo && videoStream ? (
                      <div className="cf-fs-media w-full h-full">
                        <StreamVideo
                          stream={videoStream}
                          muted={true}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-2 p-4 text-center">
                        <AvatarImg
                          src={p.avatarUrl}
                          alt={`${p.username} avatar`}
                          className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover border border-white/10"
                        />
                        <div>
                          <p className="text-sm font-semibold text-white">{p.username}</p>
                          <p className="text-[11px] text-zinc-400">
                            {isSelf
                              ? webrtc.micEnabled
                                ? t('room.voiceActive')
                                : t('room.muted')
                              : isLocallyMuted
                                ? t('room.locallyMuted')
                                : peerEntry?.connectionState === 'connected'
                                  ? t('room.peerConnected')
                                  : peerEntry?.connectionState === 'failed'
                                    ? t('room.peerFailed')
                                    : t('room.peerConnecting')}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Bottom Name Overlay */}
                    <div className="absolute inset-x-0 bottom-0 px-3 py-2 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-white truncate">
                        {p.username} {isSelf ? t('room.you') : ''}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isLocallyMuted && (
                          <VolumeX className="w-3.5 h-3.5 text-rose-400" aria-label={t('room.locallyMuted')} />
                        )}
                        {p.micMuted ? (
                          <MicOff className="w-3.5 h-3.5 text-rose-400" />
                        ) : (
                          <Mic className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Desktop-only Screen Share Hint when unsupported on Mobile/Android WebView */}
          {!supportsScreenShare && activeRoom.allowScreenShare && !dismissDesktopShareHint && (
            <div className="bg-[#13151C]/90 border-t border-white/8 px-3 py-1.5 flex items-center justify-center gap-2 text-[11px] text-zinc-400 shrink-0">
              <Monitor className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span>{t('room.shareDesktopOnly')}</span>
              <button
                type="button"
                onClick={() => setDismissDesktopShareHint(true)}
                aria-label={t('common.close')}
                className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Bottom Media Control Dock (always reachable above mobile safe area) */}
          <div className="bg-[#13151C] border-t border-white/8 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => webrtc.toggleMic()}
              aria-label={webrtc.micEnabled ? t('room.micOn') : t('room.micOff')}
              className={`min-h-11 px-3.5 sm:px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                webrtc.micEnabled
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-200'
                  : 'bg-[#1A1D26] border border-white/10 text-zinc-200 hover:bg-[#232734]'
              }`}
            >
              {webrtc.micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4 text-rose-400" />}
              <span className="hidden min-[380px]:inline">
                {webrtc.micEnabled ? t('room.micOn') : t('room.micOff')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => webrtc.toggleCam()}
              aria-label={webrtc.camEnabled ? t('room.camOn') : t('room.camOff')}
              className={`min-h-11 px-3.5 sm:px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                webrtc.camEnabled
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-200'
                  : 'bg-[#1A1D26] border border-white/10 text-zinc-200 hover:bg-[#232734]'
              }`}
            >
              {webrtc.camEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4 text-zinc-400" />}
              <span className="hidden min-[380px]:inline">
                {webrtc.camEnabled ? t('room.camOn') : t('room.camOff')}
              </span>
            </button>

            {(supportsScreenShare || webrtc.screenSharing) && (
              <button
                type="button"
                onClick={() => webrtc.toggleScreenShare()}
                disabled={!activeRoom.allowScreenShare && !webrtc.screenSharing}
                aria-label={webrtc.screenSharing ? t('room.stopShare') : t('room.shareScreen')}
                className={`min-h-11 px-3.5 sm:px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 ${
                  webrtc.screenSharing
                    ? 'callfoxy-gradient text-white'
                    : 'bg-[#1A1D26] border border-white/10 text-zinc-200 hover:bg-[#232734]'
                }`}
              >
                {webrtc.screenSharing ? <MonitorOff className="w-4 h-4" /> : <Monitor className="w-4 h-4" />}
                <span className="hidden min-[380px]:inline">
                  {webrtc.screenSharing ? t('room.stopShare') : t('room.shareScreen')}
                </span>
              </button>
            )}
          </div>
        </section>

        {/* Right: Tabbed Chat / Soundboard / Effects */}
        <aside
          aria-label="Room tools"
          className={`${
            mobilePanel === 'drawer' ? 'flex' : 'hidden lg:flex'
          } lg:col-span-4 bg-[#13151C] border-l border-white/8 flex-col min-h-0`}
        >
          <div role="tablist" aria-label="Room communication panels" className="grid grid-cols-3 border-b border-white/8 p-1.5 gap-1 bg-[#0F1117]">
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'chat'}
              onClick={() => setRightTab('chat')}
              className={`min-h-9 py-2 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                rightTab === 'chat' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>{t('room.tabChat')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'soundboard'}
              onClick={() => setRightTab('soundboard')}
              className={`min-h-9 py-2 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                rightTab === 'soundboard' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Music2 className="w-3.5 h-3.5" />
              <span>{t('room.tabSoundboard')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'effects'}
              onClick={() => setRightTab('effects')}
              className={`min-h-9 py-2 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                rightTab === 'effects' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{t('room.tabEffects')}</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 flex flex-col">
            {rightTab === 'chat' && (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {messages.length === 0 ? (
                    <p className="text-xs text-zinc-500 text-center py-8">
                      {t('room.noMessages')}
                    </p>
                  ) : (
                    messages.map((m) =>
                      m.type === 'system' ? (
                        <div key={m.id} className="text-center text-[11px] text-zinc-400 py-1">
                          {m.content}
                        </div>
                      ) : (
                        <div key={m.id} className="flex items-start gap-2.5">
                          <AvatarImg
                            src={m.senderAvatar}
                            alt={`${m.senderName} avatar`}
                            className="w-7 h-7 rounded-lg object-cover shrink-0 mt-0.5"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-2">
                              <span className="text-xs font-semibold text-white truncate">
                                {m.senderName}
                              </span>
                              <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                                {new Date(m.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            <p className="text-sm text-zinc-200 break-words leading-snug mt-0.5">
                              {m.content}
                            </p>
                          </div>
                        </div>
                      )
                    )
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Emoji Bar & Message Form */}
                <div className="border-t border-white/8 p-3 space-y-2 bg-[#0F1117]">
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {EMOJI_SHORTCUTS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setChatText((prev) => prev + emoji)}
                        aria-label={`Insert ${emoji}`}
                        className="px-2 py-1 rounded-md bg-[#1A1D26] hover:bg-[#232734] text-xs cursor-pointer shrink-0"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                  <form onSubmit={handleSendChat} className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label="Room chat message"
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      placeholder={t('room.messagePlaceholder', { name: activeRoom.name })}
                      maxLength={1000}
                      className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                    />
                    <button
                      type="submit"
                      aria-label={t('social.send')}
                      className="p-2.5 rounded-xl callfoxy-gradient text-white cursor-pointer hover:opacity-95 shrink-0"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              </div>
            )}

            {rightTab === 'soundboard' && (
              <SoundboardPanel allowRoomPlayback={activeRoom.allowSoundboard} />
            )}

            {rightTab === 'effects' && (
              <EffectsPanel
                voiceEffect={webrtc.voiceEffect}
                pitchSemitones={webrtc.pitchSemitones}
                videoFilter={webrtc.videoFilter}
                devices={webrtc.devices}
                selectedMicId={webrtc.selectedMicId}
                selectedCamId={webrtc.selectedCamId}
                onVoiceEffectChange={webrtc.setVoiceEffect}
                onVideoFilterChange={webrtc.setVideoFilter}
                onMicDeviceChange={webrtc.switchMicDevice}
                onCamDeviceChange={webrtc.switchCamDevice}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Participant Discord-Style Context Menu */}
      {contextMenu && contextMenuFriendInfo && (
        <ParticipantContextMenu
          participant={contextMenu.participant}
          position={{ x: contextMenu.x, y: contextMenu.y }}
          onClose={() => setContextMenu(null)}
          localMuted={Boolean(contextMenuPeerPref?.muted)}
          localVolume={contextMenuPeerPref?.volume ?? 1}
          onToggleLocalMute={() => {
            const p = contextMenu.participant;
            const willMute = !webrtc.peerAudioPrefs[p.uid]?.muted;
            webrtc.togglePeerLocalMute(p.uid);
            pushToast(
              'info',
              willMute
                ? t('toast.userMutedLocal', { name: p.username })
                : t('toast.userUnmutedLocal', { name: p.username })
            );
          }}
          onVolumeChange={(vol) => webrtc.setPeerAudioVolume(contextMenu.participant.uid, vol)}
          soundboardMuted={Boolean(mutedSoundboardUids[contextMenu.participant.uid])}
          onToggleSoundboardMute={() =>
            toggleMuteUserSoundboard(contextMenu.participant.uid, contextMenu.participant.username)
          }
          friendStatus={contextMenuFriendInfo.status}
          onAddFriend={() => sendFriendRequest(contextMenu.participant.uid, contextMenu.participant.username)}
          onAcceptFriend={() => {
            if (contextMenuFriendInfo.incomingRequestId) {
              respondFriendRequest(contextMenuFriendInfo.incomingRequestId, 'accept');
            }
          }}
          onSendDm={() => openDmWithUser(contextMenu.participant.uid, { navigate: true })}
          onOpenGroupModal={() => setGroupInviteTarget(contextMenu.participant)}
        />
      )}

      {/* Group Invite / Create Modal */}
      <GroupInviteModal
        target={groupInviteTarget}
        groups={groups}
        onInviteToGroup={inviteUserToGroup}
        onCreateGroupWithTarget={(name, targetUid) => createPrivateGroup(name, [targetUid])}
        onClose={() => setGroupInviteTarget(null)}
      />

      {/* Invite Modal */}
      {inviteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="room-invite-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md bg-[#13151C] border border-white/10 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 id="room-invite-title" className="font-display text-lg font-semibold text-white">
                {t('room.invitationsTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                aria-label={t('common.close')}
                className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeRoomInviteCode ? (
              <div className="p-3.5 rounded-xl bg-[#0B0C10] border border-white/10 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] text-zinc-400">{t('room.primaryInviteCode')}</p>
                  <p className="font-mono text-base font-bold text-orange-300 tracking-wider truncate">
                    {activeRoomInviteCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyInviteCode(activeRoomInviteCode)}
                  className="px-3 py-1.5 rounded-lg bg-[#1A1D26] hover:bg-[#232734] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? t('common.copied') : t('common.copy')}</span>
                </button>
              </div>
            ) : (
              <p className="text-xs text-zinc-400">
                {t('room.shareRoomHint', { name: activeRoom.name })}
              </p>
            )}

            {isHost && (
              <div className="space-y-3 pt-2 border-t border-white/8">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-300">{t('room.managedInvites')}</span>
                  <button
                    type="button"
                    onClick={handleGenerateInvite}
                    className="px-2.5 py-1 rounded-lg callfoxy-gradient text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    {t('room.generateCode')}
                  </button>
                </div>

                <div className="max-h-40 overflow-y-auto space-y-2">
                  {invitations.map((inv) => (
                    <div
                      key={inv.id}
                      className="px-3 py-2 rounded-lg bg-[#0B0C10] border border-white/8 flex items-center justify-between"
                    >
                      <span className="font-mono text-xs text-white">{inv.code}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyInviteCode(inv.code)}
                          aria-label={`${t('common.copy')} ${inv.code}`}
                          className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevokeInvite(inv.id)}
                          aria-label={`${t('common.delete')} ${inv.code}`}
                          className="p-1 text-zinc-400 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Host Settings & Bans Modal */}
      {hostModalOpen && isHost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="host-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-[#13151C] border border-white/10 rounded-2xl p-6 space-y-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 id="host-modal-title" className="font-display text-lg font-semibold text-white">
                {t('room.hostSettingsTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setHostModalOpen(false)}
                aria-label={t('common.close')}
                className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveHostSettings} className="space-y-4">
              <div className="space-y-1">
                <label htmlFor="host-room-name" className="block text-xs font-medium text-zinc-300">
                  {t('create.nameLabel')}
                </label>
                <input
                  id="host-room-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  maxLength={60}
                  required
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="host-room-desc" className="block text-xs font-medium text-zinc-300">
                  {t('create.descLabel')}
                </label>
                <input
                  id="host-room-desc"
                  type="text"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  maxLength={300}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="host-vis" className="block text-xs font-medium text-zinc-300">
                    {t('create.visibility')}
                  </label>
                  <select
                    id="host-vis"
                    value={editPublic ? 'public' : 'private'}
                    onChange={(e) => setEditPublic(e.target.value === 'public')}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white"
                  >
                    <option value="public">{t('common.public')}</option>
                    <option value="private">{t('common.private')}</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="host-cap" className="block text-xs font-medium text-zinc-300">
                    Max (2–12)
                  </label>
                  <input
                    id="host-cap"
                    type="number"
                    min={2}
                    max={12}
                    value={editMax}
                    onChange={(e) => setEditMax(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="host-pass" className="block text-xs font-medium text-zinc-300">
                    {t('room.setNewPasscode')}
                  </label>
                  <input
                    id="host-pass"
                    type="password"
                    value={editPasscode}
                    onChange={(e) => setEditPasscode(e.target.value)}
                    placeholder={t('common.optional')}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="host-theme" className="block text-xs font-medium text-zinc-300">
                    {t('room.appearanceTheme')}
                  </label>
                  <select
                    id="host-theme"
                    value={editTheme}
                    onChange={(e) => setEditTheme(e.target.value as RoomTheme)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white"
                  >
                    <option value="ember">Ember</option>
                    <option value="aurora">Aurora</option>
                    <option value="midnight">Midnight</option>
                    <option value="crimson">Crimson</option>
                  </select>
                </div>
              </div>

              {activeRoom.hasPasscode && (
                <button
                  type="button"
                  onClick={handleClearPasscode}
                  className="text-xs text-amber-400 hover:text-amber-300 cursor-pointer"
                >
                  {t('room.removePasscode')}
                </button>
              )}

              <div className="space-y-2 pt-2">
                <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                  <span>{t('room.allowScreenLabel')}</span>
                  <input
                    type="checkbox"
                    checked={editAllowScreen}
                    onChange={(e) => setEditAllowScreen(e.target.checked)}
                    className="accent-[#FF6B2C]"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                  <span>{t('room.allowSoundLabel')}</span>
                  <input
                    type="checkbox"
                    checked={editAllowSound}
                    onChange={(e) => setEditAllowSound(e.target.checked)}
                    className="accent-[#FF6B2C]"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-white/8">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteRoom(true)}
                  className="px-3.5 py-2 rounded-xl bg-rose-600/20 border border-rose-500/30 text-rose-300 text-xs font-semibold cursor-pointer"
                >
                  {t('room.deleteRoom')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl callfoxy-gradient text-white text-xs font-semibold cursor-pointer"
                >
                  {t('room.saveChanges')}
                </button>
              </div>
            </form>

            {/* Banned Users Management */}
            <div className="pt-4 border-t border-white/8 space-y-2">
              <h3 className="text-xs font-semibold text-zinc-300">
                {t('room.bannedUsers', { count: bans.length })}
              </h3>
              {bans.length === 0 ? (
                <p className="text-xs text-zinc-500">{t('room.noBans')}</p>
              ) : (
                <div className="space-y-2">
                  {bans.map((b) => (
                    <div
                      key={b.uid}
                      className="px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/8 flex items-center justify-between"
                    >
                      <div>
                        <p className="text-xs font-medium text-white">{b.username}</p>
                        <p className="text-[11px] text-zinc-500">{b.reason}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnban(b.uid)}
                        className="px-2.5 py-1 rounded-lg bg-[#1A1D26] hover:bg-[#232734] text-xs text-emerald-300 cursor-pointer"
                      >
                        {t('room.unban')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(banTarget)}
        title={t('room.banTitle', { name: banTarget?.username || '' })}
        description={t('room.banDesc')}
        confirmLabel={t('room.banConfirm')}
        destructive
        onConfirm={handleConfirmBan}
        onCancel={() => setBanTarget(null)}
      />

      <ConfirmDialog
        open={confirmDeleteRoom}
        title={t('room.deleteRoomTitle')}
        description={t('room.deleteRoomDesc')}
        confirmLabel={t('room.deleteRoom')}
        destructive
        onConfirm={handleDeleteRoom}
        onCancel={() => setConfirmDeleteRoom(false)}
      />
    </div>
  );
}
