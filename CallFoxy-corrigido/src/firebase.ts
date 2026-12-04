import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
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
import type { RoomSummary, UserIdentity, SoundboardClip } from './types/callfoxy';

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

export async function signInWithGoogleAccount() {
  return signInWithPopup(auth, googleProvider);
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

  const privatePath = `users/${user.uid}`;
  const publicPath = `publicProfiles/${user.uid}`;
  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        email: user.email || `${user.uid}@users.callfoxy.app`,
        username: profile.username.slice(0, 32),
        avatarUrl: (profile.avatarUrl || '').slice(0, 500),
        bio: (profile.bio || '').slice(0, 240),
        status: profile.status,
        soundboardMuted: profile.soundboardMuted,
        soundboardVolume: profile.soundboardVolume,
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
  const path = `rooms/${roomId}/messages`;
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
