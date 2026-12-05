import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithCredential,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  type User as FirebaseAuthUser,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  serverTimestamp,
  collection,
  addDoc,
  deleteDoc,
} from 'firebase/firestore';
import { SocialLogin } from '@capgo/capacitor-social-login';
import firebaseConfig from '../firebase-applet-config.json';
import { isNativeCapacitor } from './config/api';
import { generateFallbackUsername } from './utils/authErrors';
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
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

let nativeGoogleInitPromise: Promise<void> | null = null;
async function ensureNativeGoogleLoginInitialized(): Promise<void> {
  if (!nativeGoogleInitPromise) {
    const webClientId =
      (import.meta.env?.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined)?.trim() ||
      firebaseConfig.oAuthClientId;
    if (!webClientId) {
      throw new Error('GOOGLE_NATIVE_CONFIG');
    }
    nativeGoogleInitPromise = SocialLogin.initialize({
      google: {
        webClientId,
        mode: 'online',
        skipAuthOnlyAuthorizationAfterSignIn: true,
      },
    }).catch((err) => {
      nativeGoogleInitPromise = null;
      throw err;
    });
  }
  return nativeGoogleInitPromise;
}

// Coordinate Email/Password signup so onAuthStateChanged waits until updateProfile + Firestore user doc finish
let pendingRegistrationPromise: Promise<void> | null = null;
let pendingRegistrationUsername: string | null = null;

export async function waitForPendingRegistration(): Promise<string | null> {
  if (pendingRegistrationPromise) {
    await pendingRegistrationPromise.catch(() => undefined);
  }
  return pendingRegistrationUsername;
}

export function clearPendingRegistrationUsername(): void {
  pendingRegistrationUsername = null;
}

export function isStandaloneOrMobileWebView(): boolean {
  if (isNativeCapacitor()) return true;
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

export async function ensureFirebaseUserDoc(
  fbUser: FirebaseAuthUser,
  overrides?: {
    username?: string;
    displayName?: string;
    avatarUrl?: string;
    preferredLanguage?: 'en' | 'pt-BR' | 'fr';
  }
): Promise<void> {
  if (!fbUser || fbUser.isAnonymous) return;

  const fallbackName = generateFallbackUsername(fbUser.email || fbUser.uid);
  const rawName = (overrides?.username || fbUser.displayName || fallbackName).trim();
  const safeUsername = (rawName.length >= 2 ? rawName : fallbackName).slice(0, 32);
  const safeDisplayName = (overrides?.displayName || fbUser.displayName || safeUsername).trim().slice(0, 64);
  const usernameLower = normalizeUsernameKey(safeUsername).slice(0, 32);
  const safeAvatar = (overrides?.avatarUrl || fbUser.photoURL || '/src/assets/images/avatar_fox_orange_1796410113166.jpg').slice(0, 500);
  const safeEmail = (fbUser.email || `${fbUser.uid}@users.callfoxy.app`).slice(0, 254);

  const userRef = doc(db, 'users', fbUser.uid);
  const privatePath = `users/${fbUser.uid}`;
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: fbUser.uid,
        email: safeEmail,
        displayName: safeDisplayName,
        username: safeUsername,
        usernameLower,
        avatarUrl: safeAvatar,
        bio: '',
        status: 'online',
        soundboardMuted: false,
        soundboardVolume: 0.8,
        preferredLanguage: overrides?.preferredLanguage || 'en',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }

  const publicRef = doc(db, 'publicProfiles', fbUser.uid);
  try {
    const pubSnap = await getDoc(publicRef);
    if (!pubSnap.exists()) {
      await setDoc(publicRef, {
        uid: fbUser.uid,
        username: safeUsername,
        usernameLower,
        avatarUrl: safeAvatar,
        bio: '',
        status: 'online',
        isGuest: false,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if public profile already exists
  }

  try {
    if (usernameLower.length >= 2) {
      const key = `u_${await sha256Hex(usernameLower)}`;
      const usernameRef = doc(db, 'usernames', key);
      const existingClaim = await getDoc(usernameRef);
      if (!existingClaim.exists()) {
        await setDoc(usernameRef, {
          key,
          uid: fbUser.uid,
          username: safeUsername,
          updatedAt: serverTimestamp(),
        });
      }
    }
    if (fbUser.email) {
      const emailHash = `e_${await sha256Hex(fbUser.email.trim().toLowerCase())}`;
      const emailRef = doc(db, 'emailLookup', emailHash);
      const existingEmail = await getDoc(emailRef);
      if (!existingEmail.exists()) {
        await setDoc(emailRef, {
          emailHash,
          uid: fbUser.uid,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch {
    // Non-fatal index reservation
  }
}

export async function consumeGoogleRedirectResult(): Promise<{ error: string | null }> {
  if (isNativeCapacitor()) return { error: null };
  try {
    const result = await getRedirectResult(auth);
    if (result?.user) {
      await ensureFirebaseUserDoc(result.user).catch(() => undefined);
    }
    return { error: null };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : String(err);
    return { error: code || msg };
  }
}

export async function signInWithGoogleAccount() {
  if (isNativeCapacitor()) {
    await ensureNativeGoogleLoginInitialized();
    const res = await SocialLogin.login({
      provider: 'google',
      options: {
        style: 'standard',
      },
    });
    const resultData = res?.result as { idToken?: string | null } | undefined;
    const idToken = resultData?.idToken;
    if (!idToken) {
      throw new Error('GOOGLE_NATIVE_NO_ID_TOKEN');
    }
    const credential = GoogleAuthProvider.credential(idToken);
    const cred = await signInWithCredential(auth, credential);
    if (cred.user) {
      await ensureFirebaseUserDoc(cred.user).catch(() => undefined);
    }
    return cred;
  }

  try {
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user) {
      await ensureFirebaseUserDoc(cred.user).catch(() => undefined);
    }
    return cred;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      msg.includes('popup-blocked')
    ) {
      try {
        await signInWithRedirect(auth, googleProvider);
        return;
      } catch {
        throw new Error('GOOGLE_REDIRECT_FAILED');
      }
    }
    throw err;
  }
}

export async function signInWithEmailAccount(email: string, password: string) {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  if (cred.user) {
    await ensureFirebaseUserDoc(cred.user).catch(() => undefined);
  }
  return cred;
}

export async function registerWithEmailAccount(email: string, password: string, username?: string) {
  const cleanEmail = email.trim();
  const trimmedUsername = (username || '').trim().slice(0, 32);
  const finalUsername = trimmedUsername.length >= 2 ? trimmedUsername : generateFallbackUsername(cleanEmail);
  pendingRegistrationUsername = finalUsername;

  let resolveGate!: () => void;
  pendingRegistrationPromise = new Promise<void>((resolve) => {
    resolveGate = resolve;
  });

  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    if (cred.user) {
      await updateProfile(cred.user, { displayName: finalUsername });
      await cred.user.getIdToken(true);
      await ensureFirebaseUserDoc(cred.user, {
        username: finalUsername,
        displayName: finalUsername,
      }).catch((err) => {
        console.warn('Firestore initial profile write warning:', err);
      });
    }
    return cred;
  } catch (err) {
    pendingRegistrationUsername = null;
    throw err;
  } finally {
    resolveGate();
    pendingRegistrationPromise = null;
  }
}

export async function signOutFirebase() {
  await signOut(auth);
  if (isNativeCapacitor()) {
    await SocialLogin.logout({ provider: 'google' }).catch(() => undefined);
  }
}

// Mirror Firebase user's profile to Firestore (non-blocking helper with structured error handler)
export async function syncFirebaseUserProfile(profile: UserIdentity): Promise<void> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous || user.uid !== profile.uid) return;

  const safeUsername = profile.username.trim().slice(0, 32) || generateFallbackUsername(user.email || user.uid);
  const safeDisplayName = (user.displayName || safeUsername).trim().slice(0, 64);
  const usernameLower = normalizeUsernameKey(safeUsername).slice(0, 32);
  const privatePath = `users/${user.uid}`;
  const publicPath = `publicProfiles/${user.uid}`;

  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: (user.email || `${user.uid}@users.callfoxy.app`).slice(0, 254),
        displayName: safeDisplayName,
        username: safeUsername,
        usernameLower,
        avatarUrl: (profile.avatarUrl || '').slice(0, 500),
        bio: (profile.bio || '').slice(0, 240),
        status: profile.status,
        soundboardMuted: profile.soundboardMuted,
        soundboardVolume: profile.soundboardVolume,
        preferredLanguage: profile.preferredLanguage || 'en',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName: safeDisplayName,
        username: safeUsername,
        usernameLower,
        avatarUrl: (profile.avatarUrl || '').slice(0, 500),
        bio: (profile.bio || '').slice(0, 240),
        status: profile.status,
        soundboardMuted: profile.soundboardMuted,
        soundboardVolume: profile.soundboardVolume,
        preferredLanguage: profile.preferredLanguage || 'en',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }

  try {
    const pubRef = doc(db, 'publicProfiles', user.uid);
    const pubSnap = await getDoc(pubRef);
    if (!pubSnap.exists()) {
      await setDoc(pubRef, {
        uid: user.uid,
        username: safeUsername,
        usernameLower,
        avatarUrl: (profile.avatarUrl || '').slice(0, 500),
        bio: (profile.bio || '').slice(0, 240),
        status: profile.status,
        isGuest: false,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(pubRef, {
        username: safeUsername,
        usernameLower,
        avatarUrl: (profile.avatarUrl || '').slice(0, 500),
        bio: (profile.bio || '').slice(0, 240),
        status: profile.status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicPath);
  }

  // Reserve username and exact hashed email lookup cleanly
  try {
    if (usernameLower.length >= 2) {
      const key = `u_${await sha256Hex(usernameLower)}`;
      await setDoc(doc(db, 'usernames', key), {
        key,
        uid: user.uid,
        username: safeUsername,
        updatedAt: serverTimestamp(),
      });
    }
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
