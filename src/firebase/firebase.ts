import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyChI11edMqqKqOb0wuMWOMwnybgeMu-EEE',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'ai-assistant-d799e.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'ai-assistant-d799e',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'ai-assistant-d799e.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '900742298448',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:900742298448:web:518c0934dda5c0590c4a55',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-YEHPK8XP3B',
};

export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp);
export const storage = getStorage(firebaseApp);

// Analytics is optional and is only initialized in supported browser contexts.
if (typeof window !== 'undefined' && firebaseConfig.measurementId) {
  void isSupported()
    .then((supported) => {
      if (supported) getAnalytics(firebaseApp);
    })
    .catch(() => undefined);
}
