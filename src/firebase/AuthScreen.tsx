import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { auth } from './firebase';
import './auth.css';

type AuthMode = 'signin' | 'signup';

export function AuthScreen() {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'signup') {
        if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
        if (!displayName.trim()) throw new Error('Enter your name to create an account.');
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(credential.user, { displayName: displayName.trim() });
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Authentication could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  async function continueWithGoogle() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Google sign-in could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    setError('');
    setNotice('');
    if (!email.trim()) {
      setError('Enter your email address first, then choose Forgot password.');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice('Password reset email sent. Check your inbox.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send the password reset email.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-screen">
      <div className="auth-glow auth-glow-one" />
      <div className="auth-glow auth-glow-two" />
      <section className="auth-card">
        <div className="auth-brand">
          <div className="auth-brand-icon">M</div>
          <div>
            <div className="auth-brand-name">MINI ALEXA</div>
            <div className="auth-brand-subtitle">YOUR PERSONAL AI ASSISTANT</div>
          </div>
        </div>

        <div className="auth-heading">
          <span className="auth-eyebrow">{mode === 'signin' ? 'WELCOME BACK' : 'GET STARTED'}</span>
          <h1>{mode === 'signin' ? 'Sign in to continue' : 'Create your account'}</h1>
          <p>Your settings, conversations and avatar files sync securely with your account.</p>
        </div>

        <button className="auth-google" type="button" onClick={() => void continueWithGoogle()} disabled={busy}>
          <span className="google-g" aria-hidden="true">G</span>
          Continue with Google
        </button>

        <div className="auth-divider"><span />or continue with email<span /></div>

        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {mode === 'signup' ? (
            <label>
              <span>Full name</span>
              <input autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Your name" required maxLength={80} />
            </label>
          ) : null}
          <label>
            <span>Email address</span>
            <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required />
          </label>
          <label>
            <span>Password</span>
            <input type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'} minLength={mode === 'signup' ? 8 : undefined} required />
          </label>
          {mode === 'signin' ? (
            <button className="auth-forgot" type="button" onClick={() => void resetPassword()} disabled={busy}>Forgot password?</button>
          ) : null}
          {error ? <div className="auth-message auth-error" role="alert">{error}</div> : null}
          {notice ? <div className="auth-message auth-notice" role="status">{notice}</div> : null}
          <button className="auth-submit" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in securely' : 'Create account'}
          </button>
        </form>

        <div className="auth-switch">
          {mode === 'signin' ? "Don't have an account?" : 'Already have an account?'}
          <button type="button" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); setNotice(''); }}>
            {mode === 'signin' ? 'Create account' : 'Sign in'}
          </button>
        </div>
        <div className="auth-security"> <span /> Secured by Firebase Authentication </div>
      </section>
    </main>
  );
}
