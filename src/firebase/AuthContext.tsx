import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth } from './firebase';

type FirebaseAuthContextValue = {
  user: User | null;
  loading: boolean;
  signOut: () => Promise<void>;
};

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null);

export function FirebaseAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => onAuthStateChanged(
    auth,
    (nextUser) => {
      setUser(nextUser);
      setLoading(false);
    },
    () => {
      setUser(null);
      setLoading(false);
    },
  ), []);

  const value = useMemo<FirebaseAuthContextValue>(() => ({
    user,
    loading,
    signOut: () => firebaseSignOut(auth),
  }), [user, loading]);

  return <FirebaseAuthContext.Provider value={value}>{children}</FirebaseAuthContext.Provider>;
}

export function useFirebaseAuth(): FirebaseAuthContextValue {
  const value = useContext(FirebaseAuthContext);
  if (!value) throw new Error('useFirebaseAuth must be used inside FirebaseAuthProvider.');
  return value;
}
