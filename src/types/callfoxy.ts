import type { LanguageCode, RoomTheme, SoundCategory, UserStatus } from '../utils/validation.ts';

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
  preferredLanguage?: LanguageCode;
}

export interface PublicUserSummary {
  uid: string;
  username: string;
  avatarUrl: string;
  bio: string;
  status: UserStatus;
  isGuest: boolean;
  online: boolean;
  activeRoomId?: string | null;
}

export interface FriendRequestRecord {
  id: string;
  fromUid: string;
  fromUsername: string;
  fromAvatar: string;
  toUid: string;
  toUsername: string;
  toAvatar: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
  updatedAt: string;
}

export interface DirectMessageRecord {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  content: string;
  createdAt: string;
}

export interface DirectThreadSummary {
  id: string;
  participantIds: [string, string];
  otherUser: PublicUserSummary;
  lastMessage: DirectMessageRecord | null;
  unreadCount: number;
  updatedAt: string;
}

export interface GroupMessageRecord {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  type: 'chat' | 'system' | 'call';
  content: string;
  roomId?: string;
  inviteCode?: string;
  createdAt: string;
}

export interface GroupChatSummary {
  id: string;
  name: string;
  ownerId: string;
  memberIds: string[];
  members: PublicUserSummary[];
  activeRoomId?: string | null;
  activeInviteCode?: string | null;
  lastMessage: GroupMessageRecord | null;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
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

export interface PeerAudioPreference {
  muted: boolean;
  volume: number;
}
