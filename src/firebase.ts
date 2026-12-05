import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  setDoc,
  updateDoc,
  serverTimestamp,
  collection,
  addDoc,
  deleteDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { normalizeUsernameKey } from './utils/validation';
import type {
  DirectMessageRecord,
  FriendRequestRecord,
  GroupChatSummary,
  GroupMessageRecord,
  RoomSummary,
  SoundboardClip,
  UserIdentity,
} from './types/callfoxy';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isStandaloneOrMobileWebView(): boolean {
  if (typeof window === 'undefined') return false;
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://');
  const ua = window.navigator.userAgent || '';
  const isAndroidWebView =
    /\bwv\b/i.test(ua) || (/Android/i.test(ua) && /Version\/[\d.]+/i.test(ua));
  return Boolean(isStandalone || isAndroidWebView);
}

export async function consumeGoogleRedirectResult(): Promise<{ error: string | null }> {
  try {
    await getRedirectResult(auth);
    return { error: null };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : String(err);
    return { error: code || msg };
  }
}

export async function signInWithGoogleAccount() {
  if (isStandaloneOrMobileWebView()) {
    try {
      await signInWithRedirect(auth, googleProvider);
      return;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        code.includes('operation-not-supported') ||
        code.includes('unauthorized-domain') ||
        code.includes('web-storage-unsupported')
      ) {
        throw new Error('GOOGLE_REDIRECT_FAILED');
      }
      throw err;
    }
  }

  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : '';
    if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
      const isMobileUa = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (isMobileUa) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          throw new Error('GOOGLE_REDIRECT_FAILED');
        }
      }
      throw new Error('GOOGLE_POPUP_BLOCKED');
    }
    throw err;
  }
}

export async function signInWithEmailAccount(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email, password);
}

export async function registerWithEmailAccount(email: string, password: string, username: string) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (cred.user && username) {
    await updateProfile(cred.user, { displayName: username });
  }
  return cred;
}

export async function signOutFirebase() {
  return signOut(auth);
}

// Mirror verified Firebase user's profile to Firestore (non-blocking helper with structured error handler)
export async function syncFirebaseUserProfile(profile: UserIdentity): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.uid !== profile.uid) return;

  const usernameLower = normalizeUsernameKey(profile.username).slice(0, 32);
  const privatePath = `users/${user.uid}`;
  const publicPath = `publicProfiles/${user.uid}`;
  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        email: user.email || `${user.uid}@users.callfoxy.app`,
        username: profile.username.slice(0, 32),
        usernameLower,
        avatarUrl: (profile.avatarUrl || '').slice(0, 500),
        bio: (profile.bio || '').slice(0, 240),
        status: profile.status,
        soundboardMuted: profile.soundboardMuted,
        soundboardVolume: profile.soundboardVolume,
        preferredLanguage: profile.preferredLanguage || 'en',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }

  try {
    await setDoc(
      doc(db, 'publicProfiles', user.uid),
      {
        uid: user.uid,
        username: profile.username.slice(0, 32),
        usernameLower,
        avatarUrl: (profile.avatarUrl || '').slice(0, 500),
        bio: (profile.bio || '').slice(0, 240),
        status: profile.status,
        isGuest: false,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicPath);
  }

  // Reserve username and exact hashed email lookup cleanly
  try {
    const key = `u_${await sha256Hex(usernameLower)}`;
    await setDoc(doc(db, 'usernames', key), {
      key,
      uid: user.uid,
      username: profile.username.slice(0, 32),
      updatedAt: serverTimestamp(),
    });
    if (user.email) {
      const emailHash = `e_${await sha256Hex(user.email.trim().toLowerCase())}`;
      await setDoc(doc(db, 'emailLookup', emailHash), {
        emailHash,
        uid: user.uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if another index doc already exists
  }
}

export async function syncFriendRequestToFirestore(req: FriendRequestRecord): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  try {
    await setDoc(doc(db, 'friendRequests', req.id), {
      id: req.id,
      fromUid: req.fromUid,
      fromUsername: req.fromUsername.slice(0, 32),
      toUid: req.toUid,
      toUsername: req.toUsername.slice(0, 32),
      status: req.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal mirror when target/sender is a guest
  }
}

export async function syncFriendLinkToFirestore(friend: { uid: string; username: string; avatarUrl?: string }): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  try {
    await setDoc(doc(db, 'users', user.uid, 'friends', friend.uid), {
      uid: friend.uid,
      username: friend.username.slice(0, 32),
      avatarUrl: (friend.avatarUrl || '').slice(0, 500),
      addedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal mirror
  }
}

export async function syncDmMessageToFirestore(
  threadId: string,
  participantIds: [string, string],
  message: DirectMessageRecord
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.uid !== message.senderId) return;
  try {
    await setDoc(
      doc(db, 'dmThreads', threadId),
      {
        id: threadId,
        participantIds,
        lastMessagePreview: message.content.slice(0, 200),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await setDoc(doc(db, 'dmThreads', threadId, 'messages', message.id), {
      id: message.id,
      threadId,
      senderId: user.uid,
      senderName: message.senderName.slice(0, 32),
      content: message.content.slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal mirror
  }
}

export async function syncGroupToFirestore(group: GroupChatSummary): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !group.memberIds.includes(user.uid)) return;
  try {
    await setDoc(
      doc(db, 'groups', group.id),
      {
        id: group.id,
        name: group.name.slice(0, 50),
        ownerId: group.ownerId,
        memberIds: group.memberIds.slice(0, 25),
        activeRoomId: group.activeRoomId || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await setDoc(doc(db, 'groups', group.id, 'members', user.uid), {
      uid: user.uid,
      groupId: group.id,
      username: (user.displayName || 'Member').slice(0, 32),
      role: group.ownerId === user.uid ? 'owner' : 'member',
      joinedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal mirror
  }
}

export async function syncGroupMessageToFirestore(groupId: string, message: GroupMessageRecord): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.uid !== message.senderId) return;
  try {
    await setDoc(doc(db, 'groups', groupId, 'messages', message.id), {
      id: message.id,
      groupId,
      senderId: user.uid,
      senderName: message.senderName.slice(0, 32),
      type: message.type,
      content: message.content.slice(0, 1000),
      ...(message.roomId ? { roomId: message.roomId } : {}),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal mirror
  }
}

export async function syncRoomToFirestore(room: RoomSummary): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.uid !== room.hostId) return;

  const roomPath = `rooms/${room.id}`;
  try {
    await setDoc(
      doc(db, 'rooms', room.id),
      {
        id: room.id,
        name: room.name.slice(0, 60),
        description: (room.description || '').slice(0, 300),
        isPublic: room.isPublic,
        hasPasscode: room.hasPasscode,
        maxParticipants: room.maxParticipants,
        participantCount: room.participantCount,
        theme: room.theme,
        hostId: room.hostId,
        hostName: room.hostName.slice(0, 32),
        allowScreenShare: room.allowScreenShare,
        allowSoundboard: room.allowSoundboard,
        status: room.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, roomPath);
  }
}

export async function deleteRoomFromFirestore(roomId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const roomPath = `rooms/${roomId}`;
  try {
    await deleteDoc(doc(db, 'rooms', roomId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, roomPath);
  }
}

export async function syncMessageToFirestore(roomId: string, senderName: string, content: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  try {
    await addDoc(collection(db, 'rooms', roomId, 'messages'), {
      roomId,
      senderId: user.uid,
      senderName: senderName.slice(0, 32),
      type: 'chat',
      content: content.slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    // Non-fatal if user isn't registered as participant doc yet in Firestore
    console.warn('Firestore message mirror skipped:', error instanceof Error ? error.message : error);
  }
}

export async function syncSoundMetadataToFirestore(sound: SoundboardClip): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.uid !== sound.ownerId) return;
  const path = `soundboards/${sound.id}`;
  try {
    await setDoc(doc(db, 'soundboards', sound.id), {
      id: sound.id,
      ownerId: sound.ownerId,
      ownerName: sound.ownerName.slice(0, 32),
      title: sound.title.slice(0, 48),
      category: sound.category,
      fileUrl: sound.fileUrl.slice(0, 500),
      mimeType: sound.mimeType.slice(0, 64),
      sizeBytes: sound.sizeBytes,
      isShared: sound.isShared,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateSoundMetadataInFirestore(soundId: string, isShared: boolean): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const path = `soundboards/${soundId}`;
  try {
    await updateDoc(doc(db, 'soundboards', soundId), { isShared });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
