import type { AvatarSettings, ReminderItem, StoredMedia } from '../types';

const SETTINGS_KEY = 'mini-alexa.settings.v2';
const REMINDERS_KEY = 'mini-alexa.reminders.v2';
const DB_NAME = 'mini-alexa-media';
const DB_VERSION = 1;
const MEDIA_STORE = 'media';

export const DEFAULT_SETTINGS: AvatarSettings = {
  isActive: true,
  synthEngine: 'gemini',
  voiceName: 'Zephyr',
  vocalSpeed: 1,
  language: 'en-US',
  portraitId: null,
  videoId: null,
  portraitName: null,
  videoName: null,
};

export function loadSettings(): AvatarSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AvatarSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      synthEngine: parsed.synthEngine === 'browser' ? 'browser' : 'gemini',
      vocalSpeed: Math.min(2, Math.max(0.5, Number(parsed.vocalSpeed) || 1)),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AvatarSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('Could not persist settings', error);
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('This browser does not support IndexedDB media storage.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Unable to open media storage.'));
  });
}

export async function saveMedia(kind: StoredMedia['kind'], file: File): Promise<StoredMedia> {
  const db = await openDatabase();
  const record: StoredMedia = {
    id: `${kind}-${crypto.randomUUID()}`,
    kind,
    name: file.name,
    type: file.type || 'application/octet-stream',
    blob: file,
    updatedAt: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    tx.objectStore(MEDIA_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Unable to save media.'));
    tx.onabort = () => reject(tx.error ?? new Error('Media save was cancelled.'));
  });
  db.close();
  return record;
}

export async function getMedia(id: string | null): Promise<StoredMedia | null> {
  if (!id) return null;
  const db = await openDatabase();
  const result = await new Promise<StoredMedia | null>((resolve, reject) => {
    const request = db.transaction(MEDIA_STORE, 'readonly').objectStore(MEDIA_STORE).get(id);
    request.onsuccess = () => resolve((request.result as StoredMedia | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error('Unable to load media.'));
  });
  db.close();
  return result;
}

export async function deleteMedia(id: string | null): Promise<void> {
  if (!id) return;
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    tx.objectStore(MEDIA_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Unable to delete media.'));
  });
  db.close();
}

export function loadReminders(): ReminderItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(REMINDERS_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is ReminderItem =>
      item && typeof item.id === 'string' && typeof item.task === 'string' &&
      Number.isFinite(item.dueAt) && typeof item.notified === 'boolean'
    );
  } catch {
    return [];
  }
}

export function saveReminders(reminders: ReminderItem[]): void {
  try {
    localStorage.setItem(REMINDERS_KEY, JSON.stringify(reminders));
  } catch (error) {
    console.warn('Could not save reminders', error);
  }
}
