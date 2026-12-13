'use client';

import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onIdTokenChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch } from './api';
import { firebaseAuth } from './firebase';

export interface Me {
  uid: string;
  email?: string;
  emailVerified: boolean;
  status: 'INVITED' | 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  hasProfile: boolean;
  fullName: string | null;
  preferredLanguage: string | null;
  platformRoles: string[];
  membershipCount: number;
}

export interface MembershipView {
  id: string;
  scopeType: 'PLATFORM' | 'UNIVERSITY' | 'FACULTY' | 'CLASS' | 'COMPANY';
  roles: string[];
  tenantId: string | null;
  universityName: string | null;
  facultyId: string | null;
  facultyName: string | null;
  classId: string | null;
  classCode: string | null;
  className: string | null;
  companyId: string | null;
  companyName?: string | null;
  companyStatus?: string | null;
}

interface AuthState {
  user: User | null;
  me: Me | null;
  memberships: MembershipView[];
  loading: boolean;
  /** Authenticated API call (adds a fresh Firebase ID token). */
  call: <T>(path: string, init?: RequestInit) => Promise<T>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  sendReset: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refresh: (forceToken?: boolean) => Promise<Me | null>;
  /** First page after signing in: the Education Center for school people, else the marketplace. */
  landingPage: () => Promise<string>;
}

const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [memberships, setMemberships] = useState<MembershipView[]>([]);
  const [loading, setLoading] = useState(true);

  const call = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const current = firebaseAuth().currentUser;
    const idToken = current ? await current.getIdToken() : undefined;
    return apiFetch<T>(path, { ...init, idToken });
  }, []);

  const load = useCallback(async (u: User | null, forceToken = false): Promise<Me | null> => {
    if (!u) {
      setMe(null);
      setMemberships([]);
      return null;
    }
    const idToken = await u.getIdToken(forceToken);
    // creates the profile on first sign-in and activates verified, invited accounts
    await apiFetch('/me/activate', { method: 'POST', idToken }).catch(() => undefined);
    const profile = await apiFetch<Me>('/me', { idToken });
    setMe(profile);
    if (profile.status === 'ACTIVE') {
      const m = await apiFetch<{ memberships: MembershipView[] }>('/me/memberships', { idToken });
      setMemberships(m.memberships);
    } else {
      setMemberships([]);
    }
    return profile;
  }, []);

  useEffect(() => {
    return onIdTokenChanged(firebaseAuth(), async (u) => {
      setUser(u);
      try {
        await load(u);
      } catch (err) {
        setMe(null);
        // the account no longer exists / was disabled (e.g. emulator data reset): drop the stale session
        if (u && String((err as { code?: string }).code ?? '').startsWith('auth/'))
          await fbSignOut(firebaseAuth());
      } finally {
        setLoading(false);
      }
    });
  }, [load]);

  const afterSignIn = useCallback(async (u: User) => {
    const idToken = await u.getIdToken();
    await apiFetch('/me/login-events', { method: 'POST', idToken }).catch(() => undefined);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      me,
      memberships,
      loading,
      call,
      signIn: async (email, password) => {
        const cred = await signInWithEmailAndPassword(firebaseAuth(), email, password);
        await afterSignIn(cred.user);
      },
      signUp: async (email, password, fullName) => {
        const cred = await createUserWithEmailAndPassword(firebaseAuth(), email, password);
        await updateProfile(cred.user, { displayName: fullName });
        await sendEmailVerification(cred.user);
        await load(cred.user, true);
      },
      signInWithGoogle: async () => {
        const cred = await signInWithPopup(firebaseAuth(), new GoogleAuthProvider());
        await afterSignIn(cred.user);
      },
      signOut: async () => {
        await fbSignOut(firebaseAuth());
      },
      sendReset: async (email) => {
        await sendPasswordResetEmail(firebaseAuth(), email).catch((err: { code?: string }) => {
          // do not reveal whether an account exists
          if (err.code !== 'auth/user-not-found') throw err;
        });
      },
      resendVerification: async () => {
        const u = firebaseAuth().currentUser;
        if (u) await sendEmailVerification(u);
      },
      refresh: async (forceToken = false) => {
        const u = firebaseAuth().currentUser;
        if (u && forceToken) await u.reload();
        return load(firebaseAuth().currentUser, forceToken);
      },
      landingPage: () =>
        call<{ memberships: MembershipView[] }>('/me/memberships').then(
          (r) => (r.memberships.some((m) => m.scopeType !== 'PLATFORM') ? '/edu' : '/'),
          () => '/',
        ),
    }),
    [user, me, memberships, loading, call, load, afterSignIn],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Map Firebase Auth error codes to i18n keys under `auth.*`. */
export function authErrorKey(err: unknown): string | null {
  const code = (err as { code?: string }).code ?? '';
  if (
    [
      'auth/invalid-credential',
      'auth/wrong-password',
      'auth/user-not-found',
      'auth/invalid-email',
    ].includes(code)
  ) {
    return 'invalidCredentials';
  }
  if (['auth/weak-password', 'auth/password-does-not-meet-requirements'].includes(code ?? ''))
    return 'weakPassword';
  if (code === 'auth/email-already-in-use') return 'emailInUse';
  if (code === 'auth/user-disabled') return 'suspended';
  return null;
}
