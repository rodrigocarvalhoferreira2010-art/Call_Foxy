import type { RoomTheme, SoundCategory, UserStatus } from '../utils/validation.ts';

export type VoiceEffectType = 'original' | 'radio' | 'echo' | 'pitch';
export type VideoFilterType = 'none' | 'grayscale' | 'warm' | 'cool' | 'blur';

export interface UserIdentity {
  uid: string;
  username: string;
  email?: string;
  avatarUrl: string;
  bio: string;
  status: UserStatus;
  isGuest: boolean;
  soundboardMuted: boolean;
  soundboardVolume: number;
  preferredAudioInput?: string;
  preferredVideoInput?: string;
}

export interface RoomSummary {
  id: string;
  name: string;
  description: string;
  isPublic: boolean;
  hasPasscode: boolean;
  maxParticipants: number;
  participantCount: number;
  theme: RoomTheme;
  hostId: string;
  hostName: string;
  allowScreenShare: boolean;
  allowSoundboard: boolean;
  status: 'active' | 'closed';
  createdAt: string;
  updatedAt: string;
}

export interface RoomParticipantState {
  uid: string;
  roomId: string;
  username: string;
  avatarUrl: string;
  isGuest: boolean;
  isHost: boolean;
  micMuted: boolean;
  camEnabled: boolean;
  screenSharing: boolean;
  screenHasAudio: boolean;
  camStreamId?: string;
  screenStreamId?: string;
  speaking: boolean;
  joinedAt: string;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  type: 'chat' | 'system';
  content: string;
  createdAt: string;
}

export interface RoomBanRecord {
  uid: string;
  roomId: string;
  username: string;
  bannedBy: string;
  reason: string;
  createdAt: string;
}

export interface RoomInvitationRecord {
  id: string;
  roomId: string;
  createdBy: string;
  code: string;
  active: boolean;
  createdAt: string;
}

export interface SoundboardClip {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  category: SoundCategory;
  fileUrl: string;
  mimeType: string;
  sizeBytes: number;
  isShared: boolean;
  createdAt: string;
}

export type PeerConnectionStatus = 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed';

export interface PeerStreamEntry {
  peerId: string;
  connectionState: PeerConnectionStatus;
  mediaStream: MediaStream | null;
  screenStream: MediaStream | null;
}
