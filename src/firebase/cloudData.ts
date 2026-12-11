import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteObject,
  getBytes,
  getMetadata,
  ref,
  uploadBytes,
} from 'firebase/storage';
import type { User } from 'firebase/auth';
import type { AvatarSettings, ChatMessage, StoredMedia } from '../types';
import { db, storage } from './firebase';

const SETTINGS_DOCUMENT = 'assistant-settings';

export async function ensureUserProfile(user: User): Promise<void> {
  await setDoc(doc(db, 'users', user.uid), {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? '',
    photoURL: user.photoURL ?? '',
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

export async function getUserSettings(uid: string): Promise<Partial<AvatarSettings> | null> {
  const snapshot = await getDoc(doc(db, 'users', uid, 'private', SETTINGS_DOCUMENT));
  return snapshot.exists() ? snapshot.data() as Partial<AvatarSettings> : null;
}

export async function saveUserSettings(uid: string, settings: AvatarSettings): Promise<void> {
  await setDoc(doc(db, 'users', uid, 'private', SETTINGS_DOCUMENT), {
    ...settings,
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

export async function loadUserMessages(uid: string): Promise<ChatMessage[]> {
  const messagesQuery = query(
    collection(db, 'users', uid, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(12),
  );
  const snapshot = await getDocs(messagesQuery);
  return snapshot.docs
    .map((item) => item.data() as ChatMessage)
    .filter((item) => typeof item.id === 'string' && typeof item.text === 'string')
    .reverse();
}

export async function saveUserMessages(uid: string, messages: ChatMessage[]): Promise<void> {
  if (!messages.length) return;
  const batch = writeBatch(db);
  for (const message of messages.slice(-12)) {
    const payload = {
      id: message.id,
      role: message.role,
      text: message.text.slice(0, 12000),
      createdAt: message.createdAt,
      ...(message.actionUrl ? { actionUrl: message.actionUrl } : {}),
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'users', uid, 'messages', message.id), payload, { merge: true });
  }
  await batch.commit();
}

export async function uploadAvatar(uid: string, kind: 'portrait' | 'video', file: File): Promise<{ path: string; name: string }> {
  const extension = file.type === 'image/jpeg' ? 'jpg'
    : file.type === 'image/png' ? 'png'
      : file.type === 'image/webp' ? 'webp'
        : file.type === 'video/mp4' ? 'mp4'
          : file.type === 'video/webm' ? 'webm' : 'ogg';
  const path = 'users/' + uid + '/avatars/' + kind + '-' + crypto.randomUUID() + '.' + extension;
  await uploadBytes(ref(storage, path), file, {
    contentType: file.type,
    customMetadata: { ownerUid: uid, assetKind: kind },
  });
  return { path, name: file.name };
}

export async function getCloudAvatar(uid: string, path: string, kind: 'portrait' | 'video'): Promise<StoredMedia | null> {
  const prefix = 'users/' + uid + '/avatars/';
  if (!path.startsWith(prefix)) return null;
  const storageRef = ref(storage, path);
  const [bytes, metadata] = await Promise.all([getBytes(storageRef), getMetadata(storageRef)]);
  const blob = new Blob([bytes], { type: metadata.contentType || 'application/octet-stream' });
  return {
    id: path,
    kind,
    name: metadata.name || kind,
    type: metadata.contentType || 'application/octet-stream',
    blob,
    updatedAt: metadata.updated ? new Date(metadata.updated).getTime() : Date.now(),
  };
}

export async function deleteCloudAvatar(uid: string, path: string): Promise<void> {
  const prefix = 'users/' + uid + '/avatars/';
  if (!path.startsWith(prefix)) return;
  await deleteObject(ref(storage, path));
}
