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
  Volume2,
  VideoOff,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
import { useWebRTC } from '../hooks/useWebRTC';
import { SoundboardPanel } from './SoundboardPanel';
import { EffectsPanel } from './EffectsPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { syncMessageToFirestore, syncRoomToFirestore, deleteRoomFromFirestore } from '../firebase';
import type { RoomTheme } from '../utils/validation';

const DEFAULT_AVATAR = '/src/assets/images/avatar_fox_orange_1796410113166.jpg';
const AUTOPLAY_BLOCKED_EVENT = 'callfoxy:autoplay-blocked';

// Se o navegador (sobretudo no telemóvel) bloquear a reprodução automática, avisar a sala
// para mostrar o botão "Tocar para ativar o som" em vez de ficar em silêncio/imagem parada.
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
    // O React nem sempre aplica "muted" antes do play(); no iPhone isso bloqueava o vídeo
    el.muted = muted;
    if (muted) el.setAttribute('muted', '');
    el.srcObject = stream;
    if (stream) playMediaElement(el);
  }, [stream, muted]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

function StreamAudio({ stream, kind }: { stream: MediaStream | null; kind?: 'media' | 'screen' }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) playMediaElement(el);
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline data-peer-audio={kind} className="hidden" />;
}

// Foto de perfil com recurso: se a imagem falhar (ex.: ficheiro apagado no servidor), mostra a raposa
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

// Ecrã cheio: usa a API normal; no iPhone (que não a tem para <div>) usa o ecrã cheio do próprio vídeo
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
        // Em telemóveis, rodar para horizontal quando possível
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
  } = useCallFoxy();

  const fullscreenEl = useIsFullscreen();
  const spotlightRef = useRef<HTMLDivElement | null>(null);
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

  // Wire signaling events into WebRTC hook
  useEffect(() => {
    return registerSignalListener((event) => {
      handleSignalingEvent(event);
    });
  }, [registerSignalListener, handleSignalingEvent]);

  // Wire host forced mute / disable-cam enforcement
  useEffect(() => {
    return registerModForceListener((event) => {
      if (event.action === 'mute') {
        toggleMic(true);
      } else if (event.action === 'disable-cam') {
        toggleCam(true);
      }
    });
  }, [registerModForceListener, toggleMic, toggleCam]);

  // Auto-scroll chat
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

  const activeScreenShare = useMemo(() => {
    if (webrtc.localScreenStream && user) {
      return {
        uid: user.uid,
        username: user.username,
        hasAudio: webrtc.screenHasAudio,
        stream: webrtc.localScreenStream,
        isLocal: true,
      };
    }
    for (const p of participants) {
      if (p.uid !== user?.uid && p.screenSharing) {
        const entry = webrtc.peerEntries[p.uid];
        if (entry?.screenStream) {
          return {
            uid: p.uid,
            username: p.username,
            hasAudio: p.screenHasAudio,
            stream: entry.screenStream,
            isLocal: false,
          };
        }
      }
    }
    return null;
  }, [participants, user, webrtc.localScreenStream, webrtc.peerEntries, webrtc.screenHasAudio]);

  if (!activeRoom || !user) return null;

  const isHost = activeRoom.hostId === user.uid;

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
      pushToast('success', `Copied invite code ${code}`);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      pushToast('info', `Invite code: ${code}`);
    }
  };

  const handleGenerateInvite = async () => {
    const res = await apiFetch(`/api/rooms/${activeRoom.id}/invitations`, { method: 'POST' });
    if (res.ok) {
      await refreshActiveRoomDetails();
      pushToast('success', 'New invitation code generated.');
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    const res = await apiFetch(`/api/rooms/${activeRoom.id}/invitations/${inviteId}`, { method: 'DELETE' });
    if (res.ok) {
      await refreshActiveRoomDetails();
      pushToast('info', 'Invitation revoked.');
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
    } else {
      pushToast('info', action === 'mute' ? 'Participant muted.' : 'Participant camera disabled.');
    }
  };

  const handleKick = async (targetUid: string, username: string) => {
    const res = await apiFetch(`/api/rooms/${activeRoom.id}/kick`, {
      method: 'POST',
      body: JSON.stringify({ targetUid }),
    });
    if (res.ok) {
      pushToast('info', `Removed ${username} from the room.`);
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
      pushToast('warning', `Banned ${banTarget.username} from this room.`);
    }
  };

  const handleUnban = async (targetUid: string) => {
    const res = await apiFetch(`/api/rooms/${activeRoom.id}/bans/${targetUid}`, { method: 'DELETE' });
    if (res.ok) {
      await refreshActiveRoomDetails();
      pushToast('success', 'User unbanned.');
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
    pushToast('success', 'Room settings updated.');
  };

  const handleClearPasscode = async () => {
    const res = await apiFetch(`/api/rooms/${activeRoom.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ clearPasscode: true }),
    });
    if (res.ok) {
      pushToast('info', 'Room passcode removed.');
    }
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

  return (
    // 100dvh em vez de 100vh: no telemóvel o 100vh inclui a barra do navegador e a barra
    // de controlos (micro/câmara) ficava escondida por baixo do ecrã
    <div className="h-[calc(100dvh-4rem)] bg-[#0B0C10] flex flex-col overflow-hidden">
      {/* Room Header Bar */}
      <div className={`h-1 w-full bg-gradient-to-r ${themeLine} shrink-0`} />
      <div className="bg-[#13151C] border-b border-white/8 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-base sm:text-lg font-bold text-white truncate">
                {activeRoom.name}
              </h1>
              {activeRoom.hasPasscode && (
                <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-label="Passcode protected" />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-400">
              <span>{activeRoom.isPublic ? 'Public' : 'Private'}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {participants.length} / {activeRoom.maxParticipants} participants
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                {wsStatus === 'connected' ? (
                  <>
                    <Wifi className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-300">Connected</span>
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

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isHost) refreshActiveRoomDetails();
              setInviteOpen(true);
            }}
            className="px-3 py-1.5 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5 text-orange-400" />
            <span className="hidden sm:inline">Invite</span>
          </button>

          {isHost && (
            <button
              type="button"
              onClick={() => {
                refreshActiveRoomDetails();
                setHostModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5 text-pink-400" />
              <span className="hidden sm:inline">Host Controls</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleLeave}
            className="px-3 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/30 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>Leave</span>
          </button>
        </div>
      </div>

      {/* Mobile View Switcher */}
      <div className="lg:hidden bg-[#13151C] border-b border-white/8 px-3 py-2 grid grid-cols-3 gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setMobilePanel('stage')}
          className={`py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            mobilePanel === 'stage' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400'
          }`}
        >
          Stage
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('participants')}
          className={`py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            mobilePanel === 'participants' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400'
          }`}
        >
          People ({participants.length})
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('drawer')}
          className={`py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            mobilePanel === 'drawer' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400'
          }`}
        >
          Chat & Tools
        </button>
      </div>

      {/* Main 3-Column Discord-Inspired Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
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
              Participants ({participants.length})
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {participants.map((p) => {
              const isSelf = p.uid === user.uid;
              const peer = webrtc.peerEntries[p.uid];
              const retryCount = webrtc.reconnectingPeers[p.uid];
              const connLabel = isSelf
                ? 'Local'
                : retryCount
                  ? `Reconnecting (${retryCount})`
                  : peer?.connectionState === 'connected'
                    ? 'Connected'
                    : peer?.connectionState === 'failed'
                      ? 'Failed'
                      : 'Connecting';

              return (
                <div
                  key={p.uid}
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
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {p.isGuest ? 'Guest' : 'Member'} · {connLabel}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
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
                    </div>
                  </div>

                  {/* Host Moderation Actions */}
                  {isHost && !isSelf && (
                    <div className="flex items-center justify-end gap-1 pt-1 border-t border-white/6">
                      <button
                        type="button"
                        onClick={() => handleModMedia(p.uid, 'mute')}
                        title={`Mute ${p.username}`}
                        aria-label={`Mute ${p.username}`}
                        className="px-2 py-1 rounded-md bg-[#0B0C10] hover:bg-white/10 text-[11px] text-zinc-300 cursor-pointer"
                      >
                        Mute
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModMedia(p.uid, 'disable-cam')}
                        title={`Disable ${p.username}'s camera`}
                        aria-label={`Disable camera for ${p.username}`}
                        className="px-2 py-1 rounded-md bg-[#0B0C10] hover:bg-white/10 text-[11px] text-zinc-300 cursor-pointer"
                      >
                        Cam Off
                      </button>
                      <button
                        type="button"
                        onClick={() => handleKick(p.uid, p.username)}
                        aria-label={`Kick ${p.username}`}
                        className="p-1 rounded-md bg-[#0B0C10] hover:bg-amber-500/20 text-amber-300 cursor-pointer"
                        title="Kick participant"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setBanTarget({ uid: p.uid, username: p.username })}
                        aria-label={`Ban ${p.username}`}
                        className="p-1 rounded-md bg-[#0B0C10] hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                        title="Ban participant"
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

        {/* Center: Voice / Video / Screen Share Stage */}
        <section
          aria-label="Voice and video stage"
          className={`${
            mobilePanel === 'stage' ? 'flex' : 'hidden lg:flex'
          } lg:col-span-5 flex-col min-h-0 bg-[#0B0C10]`}
        >
          {/* Remote WebRTC Audio Players (mic + screen-share audio) */}
          {Object.values(webrtc.peerEntries).map((entry) => (
            <React.Fragment key={`audio-${entry.peerId}`}>
              <StreamAudio stream={entry.mediaStream} kind="media" />
              {entry.screenStream && entry.screenStream.getAudioTracks().length > 0 && (
                <StreamAudio stream={entry.screenStream} kind="screen" />
              )}
            </React.Fragment>
          ))}

          <div className={`flex-1 overflow-y-auto p-3 sm:p-4 flex flex-col gap-4 ${participants.length <= 1 && !activeScreenShare ? 'justify-center' : ''}`}>
            {audioBlocked && (
              <button
                type="button"
                onClick={unlockAudio}
                className="self-center px-4 py-2.5 rounded-xl callfoxy-gradient text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shadow-lg animate-pulse"
              >
                <Volume2 className="w-4 h-4" />
                <span>Tap to enable audio</span>
              </button>
            )}

            {/* Prominent Screen Share Spotlight */}
            {activeScreenShare && (
              <div
                ref={spotlightRef}
                onDoubleClick={() => toggleFullscreen(spotlightRef.current)}
                className="cf-fs bg-[#13151C] border border-orange-500/40 rounded-2xl overflow-hidden"
              >
                <div className="px-4 py-2.5 border-b border-white/8 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white min-w-0">
                    <Monitor className="w-4 h-4 text-orange-400 shrink-0" />
                    <span className="truncate">{activeScreenShare.username} is sharing screen</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="hidden sm:inline text-[11px] text-zinc-400">
                      {activeScreenShare.hasAudio ? 'Screen + Audio Track' : 'Video Only (no audio shared)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleFullscreen(spotlightRef.current)}
                      aria-label={fullscreenEl ? 'Exit fullscreen' : 'Fullscreen'}
                      title={fullscreenEl ? 'Exit fullscreen' : 'Fullscreen'}
                      className="px-2.5 py-1.5 rounded-lg bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {fullscreenEl && fullscreenEl === spotlightRef.current ? (
                        <Minimize2 className="w-3.5 h-3.5" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5" />
                      )}
                      <span className="hidden sm:inline">
                        {fullscreenEl && fullscreenEl === spotlightRef.current ? 'Exit' : 'Fullscreen'}
                      </span>
                    </button>
                  </div>
                </div>
                <div className="cf-fs-media bg-black aspect-video w-full">
                  <StreamVideo
                    stream={activeScreenShare.stream}
                    muted={true}
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
            )}

            {/* Participant Video / Voice Grid */}
            <div
              className={`grid gap-3 w-full ${
                participants.length <= 1
                  ? 'grid-cols-1 max-w-xl mx-auto'
                  : participants.length <= 4
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : 'grid-cols-2 sm:grid-cols-3'
              }`}
            >
              {participants.map((p) => {
                const isSelf = p.uid === user.uid;
                const peerEntry = webrtc.peerEntries[p.uid];
                const videoStream = isSelf ? webrtc.localCamStream : peerEntry?.mediaStream || null;
                const hasLiveVideo = isSelf
                  ? Boolean(webrtc.camEnabled && webrtc.localCamStream)
                  : Boolean(p.camEnabled && peerEntry?.mediaStream && peerEntry.mediaStream.getVideoTracks().length > 0);

                return (
                  <div
                    key={p.uid}
                    onDoubleClick={(e) => hasLiveVideo && toggleFullscreen(e.currentTarget)}
                    className={`cf-fs group relative rounded-2xl overflow-hidden bg-[#13151C] border aspect-video flex items-center justify-center ${
                      p.speaking ? 'border-emerald-500' : 'border-white/8'
                    }`}
                  >
                    {hasLiveVideo && (
                      <button
                        type="button"
                        onClick={(e) => toggleFullscreen(e.currentTarget.parentElement)}
                        aria-label={`Fullscreen ${p.username}`}
                        title="Fullscreen"
                        className="absolute top-2 right-2 z-10 p-1.5 rounded-lg bg-black/55 text-white opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {hasLiveVideo && videoStream ? (
                      <StreamVideo
                        stream={videoStream}
                        // Sempre sem som: o áudio dos outros já toca no <StreamAudio> acima.
                        // Antes, com a câmara ligada, a voz tocava duas vezes (vídeo + áudio).
                        muted={true}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2.5 p-4 text-center">
                        <AvatarImg
                          src={p.avatarUrl}
                          alt={`${p.username} avatar`}
                          className="w-16 h-16 rounded-2xl object-cover border border-white/10"
                        />
                        <div>
                          <p className="text-sm font-semibold text-white">{p.username}</p>
                          <p className="text-[11px] text-zinc-400">
                            {isSelf
                              ? webrtc.micEnabled
                                ? 'Voice active'
                                : 'Muted'
                              : peerEntry?.connectionState === 'connected'
                                ? 'Peer connected'
                                : peerEntry?.connectionState === 'failed'
                                  ? 'Connection failed'
                                  : 'Connecting peer...'}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Bottom Name Overlay with Contrast Scrim */}
                    <div className="absolute inset-x-0 bottom-0 px-3 py-2 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-white truncate">
                        {p.username} {isSelf ? '(You)' : ''}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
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

          {/* Bottom Media Control Dock */}
          <div className="bg-[#13151C] border-t border-white/8 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => webrtc.toggleMic()}
              aria-label={webrtc.micEnabled ? 'Mute microphone' : 'Enable microphone'}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                webrtc.micEnabled
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-200'
                  : 'bg-[#1A1D26] border border-white/10 text-zinc-200 hover:bg-[#232734]'
              }`}
            >
              {webrtc.micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4 text-rose-400" />}
              <span className="hidden min-[380px]:inline">{webrtc.micEnabled ? 'Mic On' : 'Mic Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => webrtc.toggleCam()}
              aria-label={webrtc.camEnabled ? 'Turn camera off' : 'Turn camera on'}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                webrtc.camEnabled
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-200'
                  : 'bg-[#1A1D26] border border-white/10 text-zinc-200 hover:bg-[#232734]'
              }`}
            >
              {webrtc.camEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4 text-zinc-400" />}
              <span className="hidden min-[380px]:inline">{webrtc.camEnabled ? 'Cam On' : 'Cam Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => webrtc.toggleScreenShare()}
              // Telemóveis não permitem partilhar o ecrã a partir do navegador
              disabled={(!activeRoom.allowScreenShare || !navigator.mediaDevices?.getDisplayMedia) && !webrtc.screenSharing}
              title={!navigator.mediaDevices?.getDisplayMedia ? 'Screen sharing is not available on this device' : undefined}
              aria-label={webrtc.screenSharing ? 'Stop screen sharing' : 'Share screen'}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 ${
                webrtc.screenSharing
                  ? 'callfoxy-gradient text-white'
                  : 'bg-[#1A1D26] border border-white/10 text-zinc-200 hover:bg-[#232734]'
              }`}
            >
              {webrtc.screenSharing ? <MonitorOff className="w-4 h-4" /> : <Monitor className="w-4 h-4" />}
              <span className="hidden min-[380px]:inline">{webrtc.screenSharing ? 'Stop Share' : 'Share Screen'}</span>
            </button>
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
              className={`py-2 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                rightTab === 'chat' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'soundboard'}
              onClick={() => setRightTab('soundboard')}
              className={`py-2 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                rightTab === 'soundboard' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Music2 className="w-3.5 h-3.5" />
              <span>Soundboard</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'effects'}
              onClick={() => setRightTab('effects')}
              className={`py-2 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                rightTab === 'effects' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Effects</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 flex flex-col">
            {rightTab === 'chat' && (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {messages.length === 0 ? (
                    <p className="text-xs text-zinc-500 text-center py-8">
                      No messages yet. Start the conversation below.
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
                  <div className="flex items-center gap-1.5">
                    {EMOJI_SHORTCUTS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setChatText((prev) => prev + emoji)}
                        aria-label={`Insert ${emoji}`}
                        className="px-2 py-1 rounded-md bg-[#1A1D26] hover:bg-[#232734] text-xs cursor-pointer"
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
                      placeholder={`Message #${activeRoom.name}`}
                      maxLength={1000}
                      className="flex-1 px-3.5 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                    />
                    <button
                      type="submit"
                      aria-label="Send chat message"
                      className="p-2.5 rounded-xl callfoxy-gradient text-white cursor-pointer hover:opacity-95"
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
                Room Invitations
              </h2>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                aria-label="Close invite dialog"
                className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeRoomInviteCode ? (
              <div className="p-3.5 rounded-xl bg-[#0B0C10] border border-white/10 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] text-zinc-400">Primary Invitation Code</p>
                  <p className="font-mono text-base font-bold text-orange-300 tracking-wider">
                    {activeRoomInviteCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyInviteCode(activeRoomInviteCode)}
                  className="px-3 py-1.5 rounded-lg bg-[#1A1D26] hover:bg-[#232734] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            ) : (
              <p className="text-xs text-zinc-400">
                Share the room name ({activeRoom.name}) in Browse Rooms so friends can join.
              </p>
            )}

            {isHost && (
              <div className="space-y-3 pt-2 border-t border-white/8">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-300">Managed Invites</span>
                  <button
                    type="button"
                    onClick={handleGenerateInvite}
                    className="px-2.5 py-1 rounded-lg callfoxy-gradient text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Generate Code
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
                          aria-label={`Copy invite ${inv.code}`}
                          className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevokeInvite(inv.id)}
                          aria-label={`Revoke invite ${inv.code}`}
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
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[#13151C] border border-white/10 rounded-2xl p-6 space-y-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 id="host-modal-title" className="font-display text-lg font-semibold text-white">
                Host Room Settings & Moderation
              </h2>
              <button
                type="button"
                onClick={() => setHostModalOpen(false)}
                aria-label="Close host settings"
                className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveHostSettings} className="space-y-4">
              <div className="space-y-1">
                <label htmlFor="host-room-name" className="block text-xs font-medium text-zinc-300">
                  Room Name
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
                  Description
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
                    Visibility
                  </label>
                  <select
                    id="host-vis"
                    value={editPublic ? 'public' : 'private'}
                    onChange={(e) => setEditPublic(e.target.value === 'public')}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white"
                  >
                    <option value="public">Public</option>
                    <option value="private">Private</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="host-cap" className="block text-xs font-medium text-zinc-300">
                    Max Participants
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
                    Set New Passcode
                  </label>
                  <input
                    id="host-pass"
                    type="password"
                    value={editPasscode}
                    onChange={(e) => setEditPasscode(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="host-theme" className="block text-xs font-medium text-zinc-300">
                    Appearance Theme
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
                  Remove existing passcode
                </button>
              )}

              <div className="space-y-2 pt-2">
                <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                  <span>Allow screen sharing</span>
                  <input
                    type="checkbox"
                    checked={editAllowScreen}
                    onChange={(e) => setEditAllowScreen(e.target.checked)}
                    className="accent-[#FF6B2C]"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                  <span>Allow room soundboard</span>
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
                  Delete Room
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl callfoxy-gradient text-white text-xs font-semibold cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>

            {/* Banned Users Management */}
            <div className="pt-4 border-t border-white/8 space-y-2">
              <h3 className="text-xs font-semibold text-zinc-300">Banned Users ({bans.length})</h3>
              {bans.length === 0 ? (
                <p className="text-xs text-zinc-500">No banned users in this room.</p>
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
                        Unban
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
        title={`Ban ${banTarget?.username || 'Participant'}?`}
        description="They will be removed immediately and blocked from rejoining this room until unbanned by you."
        confirmLabel="Ban Participant"
        destructive
        onConfirm={handleConfirmBan}
        onCancel={() => setBanTarget(null)}
      />

      <ConfirmDialog
        open={confirmDeleteRoom}
        title="Delete Room?"
        description="This will close the room for all participants and permanently remove its chat history and invitations."
        confirmLabel="Delete Room"
        destructive
        onConfirm={handleDeleteRoom}
        onCancel={() => setConfirmDeleteRoom(false)}
      />
    </div>
  );
}
