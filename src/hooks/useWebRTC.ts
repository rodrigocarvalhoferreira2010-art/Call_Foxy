import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PeerAudioPreference,
  PeerConnectionStatus,
  PeerStreamEntry,
  RoomParticipantState,
  VideoFilterType,
  VoiceEffectType,
} from '../types/callfoxy';
import { VoiceEffectsProcessor } from '../utils/audioProcessor';
import { VideoEffectsProcessor } from '../utils/videoProcessor';
import { API_BASE_URL, buildApiUrl, isNativeCapacitor } from '../config/api';
import { startNativeScreenShareStream, stopNativeScreenShare } from '../native/screenShare';

export const ICE_SERVERS_ENDPOINT = buildApiUrl('/api/ice-servers', API_BASE_URL);

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function isMobileDevice(): boolean {
  if (isNativeCapacitor()) return true;
  if (typeof navigator === 'undefined') return false;
  return (
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform))
  );
}

// No telemóvel, 1280x720 sem limite de fps põe o processador a sofrer e a imagem
// enviada fica aos soluços/congelada. Usar uma resolução mais leve e a câmara frontal.
function buildCamConstraints(deviceId?: string): MediaTrackConstraints {
  const base: MediaTrackConstraints = isMobileDevice()
    ? { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } }
    : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
  return deviceId ? { ...base, deviceId: { exact: deviceId } } : { ...base, facingMode: 'user' };
}

// Abre a câmara; se a câmara guardada já não existir (comum no telemóvel), usa a frontal
async function openCamera(deviceId?: string): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ video: buildCamConstraints(deviceId) });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError' || name === 'NotReadableError')) {
      return navigator.mediaDevices.getUserMedia({ video: buildCamConstraints() });
    }
    throw err;
  }
}

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'videoinput';
}

interface PeerSenderSet {
  mic?: RTCRtpSender;
  cam?: RTCRtpSender;
  screenVideo?: RTCRtpSender;
  screenAudio?: RTCRtpSender;
}

interface UseWebRTCParams {
  localUid: string | null;
  roomId: string | null;
  participants: RoomParticipantState[];
  allowScreenShare: boolean;
  preferredAudioInput?: string;
  preferredVideoInput?: string;
  sendSignal: (msg: Record<string, unknown>) => void;
  onError: (msg: string) => void;
  /** STUN/TURN vindos do servidor (/api/ice-servers) */
  iceServers?: RTCIceServer[];
  /** Muda sempre que o servidor confirma a (re)entrada na sala */
  sessionEpoch?: number;
  messages?: {
    shareUnsupported?: string;
    sharePermissionDenied?: string;
  };
}

export function useWebRTC({
  localUid,
  roomId,
  participants,
  allowScreenShare,
  preferredAudioInput,
  preferredVideoInput,
  sendSignal,
  onError,
  iceServers,
  sessionEpoch = 0,
  messages,
}: UseWebRTCParams) {
  const iceServersRef = useRef<RTCIceServer[]>(ICE_SERVERS);
  if (iceServers && iceServers.length > 0) iceServersRef.current = iceServers;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [micEnabled, setMicEnabled] = useState(false);
  const [camEnabled, setCamEnabled] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [screenHasAudio, setScreenHasAudio] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const [voiceEffect, setVoiceEffectState] = useState<VoiceEffectType>('original');
  const [pitchSemitones, setPitchSemitones] = useState(4);
  const [videoFilter, setVideoFilterState] = useState<VideoFilterType>('none');

  const [devices, setDevices] = useState<MediaDeviceOption[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>(preferredAudioInput || '');
  const [selectedCamId, setSelectedCamId] = useState<string>(preferredVideoInput || '');

  const [localCamStream, setLocalCamStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [peerEntries, setPeerEntries] = useState<Record<string, PeerStreamEntry>>({});
  const [reconnectingPeers, setReconnectingPeers] = useState<Record<string, number>>({});
  const [peerAudioPrefs, setPeerAudioPrefs] = useState<Record<string, PeerAudioPreference>>({});

  const rawMicStreamRef = useRef<MediaStream | null>(null);
  const activeMicStreamRef = useRef<MediaStream | null>(null);
  const rawCamStreamRef = useRef<MediaStream | null>(null);
  const activeCamStreamRef = useRef<MediaStream | null>(null);
  const activeScreenStreamRef = useRef<MediaStream | null>(null);

  const voiceProcRef = useRef<VoiceEffectsProcessor>(new VoiceEffectsProcessor());
  const videoProcRef = useRef<VideoEffectsProcessor>(new VideoEffectsProcessor());

  const participantsRef = useRef<RoomParticipantState[]>(participants);
  participantsRef.current = participants;
  const localUidRef = useRef<string | null>(localUid);
  localUidRef.current = localUid;
  const roomIdRef = useRef<string | null>(roomId);
  roomIdRef.current = roomId;
  const micEnabledRef = useRef(micEnabled);
  micEnabledRef.current = micEnabled;
  const camEnabledRef = useRef(camEnabled);
  camEnabledRef.current = camEnabled;
  const screenSharingRef = useRef(screenSharing);
  screenSharingRef.current = screenSharing;

  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const peerSendersRef = useRef<Map<string, PeerSenderSet>>(new Map());
  const peerQueuesRef = useRef<Map<string, Promise<void>>>(new Map());
  const pendingNegotiationRef = useRef<Map<string, boolean>>(new Map());
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const makingOfferRef = useRef<Map<string, boolean>>(new Map());
  const ignoreOfferRef = useRef<Map<string, boolean>>(new Map());
  const reconnectAttemptsRef = useRef<Map<string, number>>(new Map());
  const reconnectTimersRef = useRef<Map<string, number>>(new Map());
  const peerStreamBucketsRef = useRef<Map<string, Map<string, MediaStream>>>(new Map());
  const peerTrackKeysRef = useRef<Map<string, { mediaKey: string; screenKey: string }>>(new Map());
  const observedStreamsRef = useRef<WeakSet<MediaStream>>(new WeakSet());
  const observedTracksRef = useRef<WeakSet<MediaStreamTrack>>(new WeakSet());

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const mapped: MediaDeviceOption[] = list
        .filter((d) => d.kind === 'audioinput' || d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label:
            d.label ||
            (d.kind === 'audioinput' ? `Microphone ${idx + 1}` : `Camera ${idx + 1}`),
          kind: d.kind as 'audioinput' | 'videoinput',
        }));
      setDevices(mapped);
    } catch {
      // Ignore enumeration errors on restricted browsers
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    md.addEventListener('devicechange', refreshDevices);
    return () => md.removeEventListener('devicechange', refreshDevices);
  }, [refreshDevices]);

  const syncLocalMediaState = useCallback(
    (next: {
      micMuted?: boolean;
      camEnabled?: boolean;
      screenSharing?: boolean;
      screenHasAudio?: boolean;
      camStreamId?: string;
      screenStreamId?: string;
      speaking?: boolean;
    }) => {
      if (!roomIdRef.current) return;
      sendSignal({
        type: 'media:state',
        ...next,
      });
    },
    [sendSignal]
  );

  // Recompute clean mediaStream (mic+cam) and screenStream (screen video+audio) from peer's incoming streams
  const syncPeerEntryStreams = useCallback((peerId: string) => {
    const pc = pcsRef.current.get(peerId);
    if (!pc || pc.connectionState === 'closed') return;

    const bucket = peerStreamBucketsRef.current.get(peerId);
    const participant = participantsRef.current.find((p) => p.uid === peerId);
    const allStreams = bucket
      ? Array.from(bucket.values()).filter((s) => s.getTracks().some((t) => t.readyState !== 'ended'))
      : [];

    let screenSource: MediaStream | undefined;
    if (participant?.screenSharing) {
      if (participant.screenStreamId) {
        screenSource = allStreams.find((s) => s.id === participant.screenStreamId);
      }
      if (!screenSource) {
        const videoStreams = allStreams.filter((s) =>
          s.getVideoTracks().some((t) => t.readyState !== 'ended')
        );
        if (participant.camStreamId) {
          screenSource = videoStreams.find((s) => s.id !== participant.camStreamId);
        } else if (!participant.camEnabled && videoStreams.length === 1) {
          screenSource = videoStreams[0];
        } else if (videoStreams.length > 1) {
          screenSource = videoStreams[videoStreams.length - 1];
        }
      }
    }

    const mediaTracks: MediaStreamTrack[] = [];
    const seenMediaTrackIds = new Set<string>();
    for (const s of allStreams) {
      if (screenSource && s.id === screenSource.id) continue;
      for (const t of s.getTracks()) {
        if (t.readyState !== 'ended' && !seenMediaTrackIds.has(t.id)) {
          seenMediaTrackIds.add(t.id);
          mediaTracks.push(t);
        }
      }
    }

    const screenTracks = screenSource
      ? screenSource.getTracks().filter((t) => t.readyState !== 'ended')
      : [];

    const mediaKey = mediaTracks.map((t) => `${t.kind}:${t.id}`).sort().join('|');
    const screenKey = screenTracks.map((t) => `${t.kind}:${t.id}`).sort().join('|');
    const prevKeys = peerTrackKeysRef.current.get(peerId);

    if (prevKeys && prevKeys.mediaKey === mediaKey && prevKeys.screenKey === screenKey) {
      return;
    }
    peerTrackKeysRef.current.set(peerId, { mediaKey, screenKey });

    const nextMediaStream = mediaTracks.length > 0 ? new MediaStream(mediaTracks) : null;
    const nextScreenStream = screenTracks.length > 0 ? new MediaStream(screenTracks) : null;

    setPeerEntries((prev) => {
      const current = prev[peerId] || {
        peerId,
        connectionState: pc.connectionState as PeerConnectionStatus,
        mediaStream: null,
        screenStream: null,
      };
      return {
        ...prev,
        [peerId]: {
          ...current,
          connectionState: pc.connectionState as PeerConnectionStatus,
          mediaStream: nextMediaStream,
          screenStream: nextScreenStream,
        },
      };
    });
  }, []);

  // Re-classify streams when participant metadata (camStreamId / screenStreamId / screenSharing) updates
  useEffect(() => {
    for (const peerId of pcsRef.current.keys()) {
      syncPeerEntryStreams(peerId);
    }
  }, [participants, syncPeerEntryStreams]);

  // Serialize async operations per peer to avoid concurrent createOffer / setLocalDescription races
  const enqueuePeerTask = useCallback((peerId: string, task: () => Promise<void>) => {
    const prev = peerQueuesRef.current.get(peerId) || Promise.resolve();
    const next = prev
      .then(task)
      .catch((err) => {
        console.warn(`WebRTC peer task error (${peerId}):`, err);
      });
    peerQueuesRef.current.set(peerId, next);
    return next;
  }, []);

  const flushPendingCandidates = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queue = pendingCandidatesRef.current.get(peerId);
    if (!queue || queue.length === 0 || !pc.remoteDescription) return;
    pendingCandidatesRef.current.set(peerId, []);
    for (const candidate of queue) {
      if (pc.connectionState === 'closed') break;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn('Failed to add buffered ICE candidate:', err);
      }
    }
  }, []);

  const runNegotiation = useCallback(
    (peerId: string, options?: { iceRestart?: boolean }) => {
      return enqueuePeerTask(peerId, async () => {
        const pc = pcsRef.current.get(peerId);
        if (!pc || pc.connectionState === 'closed') return;
        if (pc.signalingState !== 'stable') {
          pendingNegotiationRef.current.set(peerId, true);
          return;
        }
        try {
          makingOfferRef.current.set(peerId, true);
          const offer = await pc.createOffer(options?.iceRestart ? { iceRestart: true } : undefined);
          if (
            pcsRef.current.get(peerId) !== pc ||
            (pc.connectionState as RTCPeerConnectionState) === 'closed' ||
            pc.signalingState !== 'stable'
          ) {
            pendingNegotiationRef.current.set(peerId, true);
            return;
          }
          await pc.setLocalDescription(offer);
          if (pc.localDescription) {
            sendSignal({
              type: 'webrtc:offer',
              targetUid: peerId,
              payload: pc.localDescription,
            });
          }
        } catch (err) {
          console.warn('WebRTC negotiation failed:', err);
        } finally {
          makingOfferRef.current.set(peerId, false);
        }
      });
    },
    [enqueuePeerTask, sendSignal]
  );

  const attachLocalTracksToPeer = useCallback((pc: RTCPeerConnection, peerId: string) => {
    let senders = peerSendersRef.current.get(peerId);
    if (!senders) {
      senders = {};
      peerSendersRef.current.set(peerId, senders);
    }

    // addTrack pode lançar exceção (ex.: faixa já terminada); isto corre dentro de efeitos
    // do React, e uma exceção aqui fazia cair o ecrã inteiro da sala.
    try {
      const micTrack = activeMicStreamRef.current?.getAudioTracks()[0] || null;
      if (micTrack && activeMicStreamRef.current && !senders.mic) {
        senders.mic = pc.addTrack(micTrack, activeMicStreamRef.current);
      }

      const camTrack = activeCamStreamRef.current?.getVideoTracks()[0] || null;
      if (camTrack && activeCamStreamRef.current && !senders.cam) {
        senders.cam = pc.addTrack(camTrack, activeCamStreamRef.current);
      }

      if (activeScreenStreamRef.current) {
        const sVideo = activeScreenStreamRef.current.getVideoTracks()[0] || null;
        if (sVideo && !senders.screenVideo) {
          senders.screenVideo = pc.addTrack(sVideo, activeScreenStreamRef.current);
        }
        const sAudio = activeScreenStreamRef.current.getAudioTracks()[0] || null;
        if (sAudio && !senders.screenAudio) {
          senders.screenAudio = pc.addTrack(sAudio, activeScreenStreamRef.current);
        }
      }
    } catch (err) {
      console.warn(`Failed attaching local tracks to peer ${peerId}:`, err);
    }
  }, []);

  const closePeer = useCallback((peerId: string) => {
    const timer = reconnectTimersRef.current.get(peerId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      reconnectTimersRef.current.delete(peerId);
    }
    const pc = pcsRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.onnegotiationneeded = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.ondatachannel = null;
      if (pc.connectionState !== 'closed') {
        pc.close();
      }
      pcsRef.current.delete(peerId);
    }
    peerSendersRef.current.delete(peerId);
    peerQueuesRef.current.delete(peerId);
    pendingNegotiationRef.current.delete(peerId);
    pendingCandidatesRef.current.delete(peerId);
    makingOfferRef.current.delete(peerId);
    ignoreOfferRef.current.delete(peerId);
    reconnectAttemptsRef.current.delete(peerId);
    peerStreamBucketsRef.current.delete(peerId);
    peerTrackKeysRef.current.delete(peerId);

    setPeerEntries((prev) => {
      if (!(peerId in prev)) return prev;
      const copy = { ...prev };
      delete copy[peerId];
      return copy;
    });
    setReconnectingPeers((prev) => {
      if (!(peerId in prev)) return prev;
      const copy = { ...prev };
      delete copy[peerId];
      return copy;
    });
  }, []);

  const ensurePeerConnection = useCallback(
    (peerId: string): RTCPeerConnection => {
      const existing = pcsRef.current.get(peerId);
      if (existing && existing.connectionState !== 'closed') {
        return existing;
      }

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      pcsRef.current.set(peerId, pc);
      peerSendersRef.current.set(peerId, {});
      peerStreamBucketsRef.current.set(peerId, new Map());

      setPeerEntries((prev) => ({
        ...prev,
        [peerId]: {
          peerId,
          connectionState: pc.connectionState as PeerConnectionStatus,
          mediaStream: prev[peerId]?.mediaStream || null,
          screenStream: prev[peerId]?.screenStream || null,
        },
      }));

      pc.onicecandidate = ({ candidate }) => {
        if (candidate) {
          sendSignal({
            type: 'webrtc:ice-candidate',
            targetUid: peerId,
            payload: candidate,
          });
        }
      };

      pc.onnegotiationneeded = () => {
        runNegotiation(peerId);
      };

      pc.ondatachannel = ({ channel }) => {
        channel.onmessage = () => {
          // Control channel heartbeat / keepalive
        };
      };

      pc.ontrack = ({ track, streams }) => {
        const incomingStream = streams[0] || new MediaStream([track]);
        let bucket = peerStreamBucketsRef.current.get(peerId);
        if (!bucket) {
          bucket = new Map();
          peerStreamBucketsRef.current.set(peerId, bucket);
        }
        if (!bucket.has(incomingStream.id)) {
          bucket.set(incomingStream.id, incomingStream);
        } else if (!incomingStream.getTracks().includes(track)) {
          incomingStream.addTrack(track);
        }

        if (!observedStreamsRef.current.has(incomingStream)) {
          observedStreamsRef.current.add(incomingStream);
          incomingStream.addEventListener('removetrack', () => {
            syncPeerEntryStreams(peerId);
          });
        }

        if (!observedTracksRef.current.has(track)) {
          observedTracksRef.current.add(track);
          track.addEventListener('ended', () => {
            syncPeerEntryStreams(peerId);
          });
        }

        syncPeerEntryStreams(peerId);
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState as PeerConnectionStatus;
        setPeerEntries((prev) => {
          const cur = prev[peerId];
          if (!cur) return prev;
          return {
            ...prev,
            [peerId]: {
              ...cur,
              connectionState: state,
            },
          };
        });

        if (state === 'connected') {
          reconnectAttemptsRef.current.set(peerId, 0);
          const existingTimer = reconnectTimersRef.current.get(peerId);
          if (existingTimer !== undefined) {
            window.clearTimeout(existingTimer);
            reconnectTimersRef.current.delete(peerId);
          }
          setReconnectingPeers((prev) => {
            if (!(peerId in prev)) return prev;
            const copy = { ...prev };
            delete copy[peerId];
            return copy;
          });
        } else if (state === 'disconnected' || state === 'failed') {
          const attempts = reconnectAttemptsRef.current.get(peerId) || 0;
          if (attempts < 3 && !reconnectTimersRef.current.has(peerId)) {
            const nextAttempt = attempts + 1;
            reconnectAttemptsRef.current.set(peerId, nextAttempt);
            setReconnectingPeers((prev) => ({ ...prev, [peerId]: nextAttempt }));
            const timerId = window.setTimeout(() => {
              reconnectTimersRef.current.delete(peerId);
              const activePc = pcsRef.current.get(peerId);
              if (!activePc || activePc.connectionState === 'closed' || activePc.connectionState === 'connected') {
                return;
              }
              if (typeof activePc.restartIce === 'function') {
                activePc.restartIce();
              }
              runNegotiation(peerId, { iceRestart: true });
            }, nextAttempt * 1200);
            reconnectTimersRef.current.set(peerId, timerId);
          }
        }
      };

      // Attach any currently active local media tracks
      attachLocalTracksToPeer(pc, peerId);

      // Initiator creates a control DataChannel so ICE & DTLS establish even when both peers join with mic & cam off
      const myUid = localUidRef.current;
      if (myUid && myUid < peerId) {
        pc.createDataChannel('callfoxy-control');
      }

      return pc;
    },
    [attachLocalTracksToPeer, runNegotiation, sendSignal, syncPeerEntryStreams]
  );

  // Sync peer connections with room participants
  const appliedEpochRef = useRef(0);
  useEffect(() => {
    // Só criar ligações depois de o servidor confirmar a entrada na sala.
    // Antes, as ofertas eram enviadas cedo demais, o servidor deitava-as fora e
    // alguns pares ficavam em "Connecting peer..." para sempre.
    if (!localUid || !roomId || !sessionEpoch) return;

    if (appliedEpochRef.current !== sessionEpoch) {
      const isReconnect = appliedEpochRef.current !== 0;
      appliedEpochRef.current = sessionEpoch;
      if (isReconnect) {
        // Reentrámos (WebSocket caiu e voltou): os outros já fecharam as ligações antigas
        for (const peerId of Array.from(pcsRef.current.keys())) {
          closePeer(peerId);
        }
      }
      // O servidor repõe o nosso estado (mic desligado, etc.) ao reentrar: voltar a anunciá-lo
      const screenStream = activeScreenStreamRef.current;
      sendSignal({
        type: 'media:state',
        micMuted: !micEnabledRef.current,
        camEnabled: camEnabledRef.current,
        camStreamId: activeCamStreamRef.current?.id || '',
        screenSharing: Boolean(screenStream),
        screenHasAudio: Boolean(screenStream && screenStream.getAudioTracks().length > 0),
        screenStreamId: screenStream?.id || '',
      });
    }

    const remoteIds = new Set(participants.filter((p) => p.uid !== localUid).map((p) => p.uid));

    // Close removed peers
    for (const peerId of Array.from(pcsRef.current.keys())) {
      if (!remoteIds.has(peerId)) {
        closePeer(peerId);
      }
    }

    // Ensure connections exist for active peers (onnegotiationneeded drives initial offer)
    for (const peerId of remoteIds) {
      if (!pcsRef.current.has(peerId)) {
        ensurePeerConnection(peerId);
      }
    }
  }, [closePeer, ensurePeerConnection, localUid, participants, roomId, sendSignal, sessionEpoch]);

  const handleSignalingEvent = useCallback(
    (event: { type: string; fromUid?: string; payload?: unknown }) => {
      const fromUid = event.fromUid;
      const myUid = localUidRef.current;
      if (!fromUid || !myUid) return;

      enqueuePeerTask(fromUid, async () => {
        const pc = ensurePeerConnection(fromUid);
        const polite = myUid > fromUid;

        if (event.type === 'webrtc:offer' && event.payload) {
          const description = event.payload as RTCSessionDescriptionInit;
          const offerCollision =
            makingOfferRef.current.get(fromUid) || pc.signalingState !== 'stable';
          const ignoreOffer = !polite && offerCollision;
          ignoreOfferRef.current.set(fromUid, ignoreOffer);
          if (ignoreOffer) return;

          const hadLocalOffer = pc.signalingState === 'have-local-offer';
          if (hadLocalOffer) {
            await pc.setLocalDescription({ type: 'rollback' });
            const senders = peerSendersRef.current.get(fromUid);
            if (senders?.mic || senders?.cam || senders?.screenVideo || senders?.screenAudio) {
              pendingNegotiationRef.current.set(fromUid, true);
            }
          }

          await pc.setRemoteDescription(new RTCSessionDescription(description));
          await flushPendingCandidates(fromUid, pc);

          const answer = await pc.createAnswer();
          if (
            pcsRef.current.get(fromUid) !== pc ||
            (pc.connectionState as RTCPeerConnectionState) === 'closed'
          ) {
            return;
          }
          await pc.setLocalDescription(answer);
          if (pc.localDescription) {
            sendSignal({
              type: 'webrtc:answer',
              targetUid: fromUid,
              payload: pc.localDescription,
            });
          }

          if (pendingNegotiationRef.current.get(fromUid) && pc.signalingState === 'stable') {
            pendingNegotiationRef.current.set(fromUid, false);
            runNegotiation(fromUid);
          }
        } else if (event.type === 'webrtc:answer' && event.payload) {
          ignoreOfferRef.current.set(fromUid, false);
          const description = event.payload as RTCSessionDescriptionInit;
          if (pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(description));
            await flushPendingCandidates(fromUid, pc);
          }
          if (pendingNegotiationRef.current.get(fromUid) && pc.signalingState === 'stable') {
            pendingNegotiationRef.current.set(fromUid, false);
            runNegotiation(fromUid);
          }
        } else if (event.type === 'webrtc:ice-candidate' && event.payload) {
          if (ignoreOfferRef.current.get(fromUid)) return;
          const candidateInit = event.payload as RTCIceCandidateInit;
          if (!pc.remoteDescription) {
            const list = pendingCandidatesRef.current.get(fromUid) || [];
            list.push(candidateInit);
            pendingCandidatesRef.current.set(fromUid, list);
            return;
          }
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidateInit));
          } catch (err) {
            console.warn('WebRTC ICE candidate error:', err);
          }
        }
      });
    },
    [enqueuePeerTask, ensurePeerConnection, flushPendingCandidates, runNegotiation, sendSignal]
  );

  // Replace or add a persistent mic/cam track across all connected peers
  const upsertMediaTrackAcrossPeers = useCallback(
    async (role: 'mic' | 'cam', newTrack: MediaStreamTrack | null, stream: MediaStream | null) => {
      for (const [peerId, pc] of pcsRef.current.entries()) {
        if (pc.connectionState === 'closed') continue;
        let senders = peerSendersRef.current.get(peerId);
        if (!senders) {
          senders = {};
          peerSendersRef.current.set(peerId, senders);
        }
        const existingSender = senders[role];
        try {
          if (existingSender) {
            await existingSender.replaceTrack(newTrack);
          } else if (newTrack && stream) {
            senders[role] = pc.addTrack(newTrack, stream);
          }
        } catch (err) {
          console.warn(`Failed updating ${role} track for peer ${peerId}:`, err);
        }
      }
    },
    []
  );

  // Microphone Start / Stop
  const toggleMic = useCallback(
    async (forceMute?: boolean) => {
      const nextEnable = forceMute ? false : !micEnabledRef.current;
      if (!nextEnable) {
        rawMicStreamRef.current?.getTracks().forEach((t) => t.stop());
        rawMicStreamRef.current = null;
        voiceProcRef.current.dispose();
        activeMicStreamRef.current = null;
        setMicEnabled(false);
        setSpeaking(false);
        await upsertMediaTrackAcrossPeers('mic', null, null);
        syncLocalMediaState({ micMuted: true, speaking: false });
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        onError('Microphone access is not supported in this browser.');
        return;
      }

      try {
        const raw = await navigator.mediaDevices.getUserMedia({
          audio: selectedMicId ? { deviceId: { exact: selectedMicId } } : true,
        });
        rawMicStreamRef.current = raw;
        voiceProcRef.current.setEffect(voiceEffect, pitchSemitones);
        const processed = await voiceProcRef.current.attach(raw);
        activeMicStreamRef.current = processed;
        setMicEnabled(true);
        await refreshDevices();
        const track = processed.getAudioTracks()[0] || null;
        await upsertMediaTrackAcrossPeers('mic', track, processed);
        syncLocalMediaState({ micMuted: false });
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          onError('Microphone permission denied. Allow microphone access in your browser settings.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          onError('No microphone device was found on this system.');
        } else {
          onError('Could not start microphone stream. Check device availability.');
        }
      }
    },
    [onError, pitchSemitones, refreshDevices, selectedMicId, syncLocalMediaState, upsertMediaTrackAcrossPeers, voiceEffect]
  );

  // Camera Start / Stop
  const toggleCam = useCallback(
    async (forceOff?: boolean) => {
      const nextEnable = forceOff ? false : !camEnabledRef.current;
      if (!nextEnable) {
        rawCamStreamRef.current?.getTracks().forEach((t) => t.stop());
        rawCamStreamRef.current = null;
        videoProcRef.current.dispose();
        activeCamStreamRef.current = null;
        setLocalCamStream(null);
        setCamEnabled(false);
        await upsertMediaTrackAcrossPeers('cam', null, null);
        syncLocalMediaState({ camEnabled: false, camStreamId: '' });
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        onError('Camera access is not supported in this browser.');
        return;
      }

      try {
        const raw = await openCamera(selectedCamId);
        rawCamStreamRef.current = raw;
        let outgoing = raw;
        if (videoFilter !== 'none') {
          outgoing = await videoProcRef.current.attach(raw, videoFilter);
        }
        activeCamStreamRef.current = outgoing;
        setLocalCamStream(outgoing);
        setCamEnabled(true);
        await refreshDevices();
        const track = outgoing.getVideoTracks()[0] || null;
        await upsertMediaTrackAcrossPeers('cam', track, outgoing);
        syncLocalMediaState({ camEnabled: true, camStreamId: outgoing.id });
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          onError('Camera permission denied. Allow camera access in your browser settings.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          onError('No camera device was detected.');
        } else {
          onError('Unable to access camera. Another application may be using it.');
        }
      }
    },
    [onError, refreshDevices, selectedCamId, syncLocalMediaState, upsertMediaTrackAcrossPeers, videoFilter]
  );

  // Screen Sharing Start / Stop
  const stopScreenShare = useCallback(async () => {
    const stream = activeScreenStreamRef.current;
    if (!stream && !screenSharingRef.current) return;

    for (const [peerId, pc] of pcsRef.current.entries()) {
      if (pc.connectionState === 'closed') continue;
      const senders = peerSendersRef.current.get(peerId);
      if (senders?.screenVideo) {
        try {
          pc.removeTrack(senders.screenVideo);
        } catch {
          // ignore
        }
        senders.screenVideo = undefined;
      }
      if (senders?.screenAudio) {
        try {
          pc.removeTrack(senders.screenAudio);
        } catch {
          // ignore
        }
        senders.screenAudio = undefined;
      }
    }

    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    }

    activeScreenStreamRef.current = null;
    setLocalScreenStream(null);
    setScreenSharing(false);
    setScreenHasAudio(false);
    if (isNativeCapacitor()) {
      await stopNativeScreenShare().catch(() => undefined);
    }
    syncLocalMediaState({ screenSharing: false, screenHasAudio: false, screenStreamId: '' });
  }, [syncLocalMediaState]);

  const toggleScreenShare = useCallback(async () => {
    if (screenSharingRef.current) {
      await stopScreenShare();
      return;
    }
    if (!allowScreenShare) {
      onError('Screen sharing is currently disabled by the room host.');
      return;
    }

    const nativeApp = isNativeCapacitor();
    if (!nativeApp && !navigator.mediaDevices?.getDisplayMedia) {
      onError(
        messagesRef.current?.shareUnsupported ||
          'Screen sharing is not supported in this browser.'
      );
      return;
    }

    try {
      let displayStream: MediaStream;
      if (nativeApp) {
        displayStream = await startNativeScreenShareStream(() => {
          void stopScreenShare();
        });
      } else {
        try {
          displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
          });
        } catch (firstErr) {
          const firstName = firstErr instanceof DOMException ? firstErr.name : '';
          if (firstName === 'AbortError' || firstName === 'NotAllowedError') {
            throw firstErr;
          }
          displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
          });
        }
      }

      const hasAudio = displayStream.getAudioTracks().length > 0;
      activeScreenStreamRef.current = displayStream;
      setLocalScreenStream(displayStream);
      setScreenSharing(true);
      setScreenHasAudio(hasAudio);

      const videoTrack = displayStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          void stopScreenShare();
        };
      }

      const audioTrack = displayStream.getAudioTracks()[0] || null;
      for (const [peerId, pc] of pcsRef.current.entries()) {
        if (pc.connectionState === 'closed') continue;
        let senders = peerSendersRef.current.get(peerId);
        if (!senders) {
          senders = {};
          peerSendersRef.current.set(peerId, senders);
        }
        if (videoTrack && !senders.screenVideo) {
          senders.screenVideo = pc.addTrack(videoTrack, displayStream);
        }
        if (audioTrack && !senders.screenAudio) {
          senders.screenAudio = pc.addTrack(audioTrack, displayStream);
        }
      }

      syncLocalMediaState({
        screenSharing: true,
        screenHasAudio: hasAudio,
        screenStreamId: displayStream.id,
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (
        name === 'NotAllowedError' ||
        code === 'PERMISSION_DENIED' ||
        msg.includes('denied') ||
        msg.includes('cancelled')
      ) {
        onError(
          messagesRef.current?.sharePermissionDenied ||
            'Screen sharing permission was cancelled or denied.'
        );
      } else if (name !== 'AbortError') {
        onError('Could not start screen sharing.');
      }
    }
  }, [allowScreenShare, onError, stopScreenShare, syncLocalMediaState]);

  // Voice Effect Switch
  const setVoiceEffect = useCallback(
    (effect: VoiceEffectType, semitones?: number) => {
      setVoiceEffectState(effect);
      if (typeof semitones === 'number') setPitchSemitones(semitones);
      voiceProcRef.current.setEffect(effect, semitones ?? pitchSemitones);
    },
    [pitchSemitones]
  );

  // Video Filter Switch (seamlessly replaces outgoing camera track)
  const setVideoFilter = useCallback(
    async (filter: VideoFilterType) => {
      setVideoFilterState(filter);
      if (!camEnabledRef.current || !rawCamStreamRef.current) return;

      if (filter === 'none') {
        videoProcRef.current.dispose();
        activeCamStreamRef.current = rawCamStreamRef.current;
        setLocalCamStream(rawCamStreamRef.current);
        const track = rawCamStreamRef.current.getVideoTracks()[0] || null;
        await upsertMediaTrackAcrossPeers('cam', track, rawCamStreamRef.current);
        syncLocalMediaState({ camEnabled: true, camStreamId: rawCamStreamRef.current.id });
      } else {
        videoProcRef.current.setFilter(filter);
        let processed = videoProcRef.current.getOutputStream();
        if (!processed) {
          processed = await videoProcRef.current.attach(rawCamStreamRef.current, filter);
        }
        activeCamStreamRef.current = processed;
        setLocalCamStream(processed);
        const track = processed.getVideoTracks()[0] || null;
        await upsertMediaTrackAcrossPeers('cam', track, processed);
        syncLocalMediaState({ camEnabled: true, camStreamId: processed.id });
      }
    },
    [syncLocalMediaState, upsertMediaTrackAcrossPeers]
  );

  // Device switching while active
  const switchMicDevice = useCallback(
    async (deviceId: string) => {
      setSelectedMicId(deviceId);
      if (!micEnabledRef.current) return;
      rawMicStreamRef.current?.getTracks().forEach((t) => t.stop());
      voiceProcRef.current.dispose();
      try {
        const raw = await navigator.mediaDevices.getUserMedia({
          audio: deviceId ? { deviceId: { exact: deviceId } } : true,
        });
        rawMicStreamRef.current = raw;
        voiceProcRef.current.setEffect(voiceEffect, pitchSemitones);
        const processed = await voiceProcRef.current.attach(raw);
        activeMicStreamRef.current = processed;
        const track = processed.getAudioTracks()[0] || null;
        await upsertMediaTrackAcrossPeers('mic', track, processed);
      } catch {
        onError('Failed to switch microphone device.');
      }
    },
    [onError, pitchSemitones, upsertMediaTrackAcrossPeers, voiceEffect]
  );

  const switchCamDevice = useCallback(
    async (deviceId: string) => {
      setSelectedCamId(deviceId);
      if (!camEnabledRef.current) return;
      rawCamStreamRef.current?.getTracks().forEach((t) => t.stop());
      videoProcRef.current.dispose();
      try {
        const raw = await openCamera(deviceId);
        rawCamStreamRef.current = raw;
        const outgoing = videoFilter === 'none' ? raw : await videoProcRef.current.attach(raw, videoFilter);
        activeCamStreamRef.current = outgoing;
        setLocalCamStream(outgoing);
        const track = outgoing.getVideoTracks()[0] || null;
        await upsertMediaTrackAcrossPeers('cam', track, outgoing);
        syncLocalMediaState({ camEnabled: true, camStreamId: outgoing.id });
      } catch {
        onError('Failed to switch camera device.');
      }
    },
    [onError, syncLocalMediaState, upsertMediaTrackAcrossPeers, videoFilter]
  );

  // Voice Activity Detection polling when mic is active
  useEffect(() => {
    if (!micEnabled || !roomId) {
      setSpeaking(false);
      return;
    }
    let lastSpeaking = false;
    const id = window.setInterval(() => {
      const level = voiceProcRef.current.getAudioLevel();
      const nowSpeaking = level > 0.045;
      if (nowSpeaking !== lastSpeaking) {
        lastSpeaking = nowSpeaking;
        setSpeaking(nowSpeaking);
        syncLocalMediaState({ speaking: nowSpeaking });
      }
    }, 180);
    return () => window.clearInterval(id);
  }, [micEnabled, roomId, syncLocalMediaState]);

  // Cleanup everything on room leave / unmount
  const cleanupAllMedia = useCallback(() => {
    rawMicStreamRef.current?.getTracks().forEach((t) => t.stop());
    rawMicStreamRef.current = null;
    activeMicStreamRef.current = null;
    voiceProcRef.current.dispose();

    rawCamStreamRef.current?.getTracks().forEach((t) => t.stop());
    rawCamStreamRef.current = null;
    activeCamStreamRef.current = null;
    videoProcRef.current.dispose();

    activeScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
    activeScreenStreamRef.current = null;
    if (isNativeCapacitor()) {
      void stopNativeScreenShare().catch(() => undefined);
    }

    for (const peerId of Array.from(pcsRef.current.keys())) {
      closePeer(peerId);
    }

    appliedEpochRef.current = 0;
    setLocalCamStream(null);
    setLocalScreenStream(null);
    setPeerEntries({});
    setReconnectingPeers({});
    setPeerAudioPrefs({});
    setMicEnabled(false);
    setCamEnabled(false);
    setScreenSharing(false);
    setScreenHasAudio(false);
    setSpeaking(false);
  }, [closePeer]);

  const setPeerAudioVolume = useCallback((peerId: string, volume: number) => {
    const clamped = Math.max(0, Math.min(1, volume));
    setPeerAudioPrefs((prev) => {
      const current = prev[peerId] || { muted: false, volume: 1 };
      return {
        ...prev,
        [peerId]: {
          muted: clamped === 0 ? true : current.muted && clamped > 0 ? false : current.muted,
          volume: clamped,
        },
      };
    });
  }, []);

  const togglePeerLocalMute = useCallback((peerId: string) => {
    setPeerAudioPrefs((prev) => {
      const current = prev[peerId] || { muted: false, volume: 1 };
      return {
        ...prev,
        [peerId]: {
          muted: !current.muted,
          volume: current.volume === 0 && current.muted ? 1 : current.volume,
        },
      };
    });
  }, []);

  useEffect(() => {
    return () => cleanupAllMedia();
  }, [cleanupAllMedia]);

  return {
    micEnabled,
    camEnabled,
    screenSharing,
    screenHasAudio,
    speaking,
    voiceEffect,
    pitchSemitones,
    videoFilter,
    devices,
    selectedMicId,
    selectedCamId,
    localCamStream,
    localScreenStream,
    peerEntries,
    reconnectingPeers,
    peerAudioPrefs,
    setPeerAudioVolume,
    togglePeerLocalMute,
    toggleMic,
    toggleCam,
    toggleScreenShare,
    stopScreenShare,
    setVoiceEffect,
    setVideoFilter,
    switchMicDevice,
    switchCamDevice,
    handleSignalingEvent,
    cleanupAllMedia,
  };
}
