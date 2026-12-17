import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  authFetch,
  logOut as signOutAll,
  setInMemorySessionToken,
  signInWithGoogle,
} from '../lib/firebase.ts';
import type { AccountStatus, OrganisationType, PermissionKey, PortalKey, RoleKey } from '../lib/rbac.ts';

export interface AuthenticatedUser {
  id: string;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  role: RoleKey;
  portal: Exclude<PortalKey, 'public'>;
  defaultPath: string;
  organisationId: string | null;
  organisationType: OrganisationType;
  accountStatus: AccountStatus;
  verificationStatus: string;
  permissions: PermissionKey[];
  additionalRolesJson?: Array<{ role: string; organisationId?: string | null; organisationType?: string }>;
}

interface AuthContextValue {
  user: AuthenticatedUser | null;
  firebaseUser: FirebaseUser | null;
  loading: boolean;
  needsSuperAdminSetup: boolean;
  refreshSession: () => Promise<AuthenticatedUser | null>;
  loginWithPassword: (email: string, password: string) => Promise<{ ok: boolean; error?: string; user?: AuthenticatedUser }>;
  registerAccount: (payload: Record<string, unknown>) => Promise<{ ok: boolean; error?: string; user?: AuthenticatedUser }>;
  loginWithGoogle: () => Promise<{ ok: boolean; error?: string; user?: AuthenticatedUser }>;
  claimSuperAdmin: (payload?: { email: string; password: string; fullName: string }) => Promise<{ ok: boolean; error?: string; user?: AuthenticatedUser }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsSuperAdminSetup, setNeedsSuperAdminSetup] = useState(false);

  const checkBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/auth/bootstrap-status');
      if (res.ok) {
        const data = await res.json();
        setNeedsSuperAdminSetup(Boolean(data.needsSuperAdminSetup));
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshSession = useCallback(async (): Promise<AuthenticatedUser | null> => {
    try {
      const res = await authFetch('/api/v1/auth/me');
      if (res.ok) {
        const data = await res.json();
        const u = data.user as AuthenticatedUser;
        setUser(u);
        return u;
      }
      setUser(null);
      return null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkBootstrap();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      await refreshSession();
    });
    return () => unsub();
  }, [checkBootstrap, refreshSession]);

  const loginWithPassword = async (email: string, password: string) => {
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'RapidAmbulance' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || 'Login failed' };
      }
      if (data.sessionToken) setInMemorySessionToken(data.sessionToken);
      const u = data.user as AuthenticatedUser;
      setUser(u);
      return { ok: true, user: u };
    } catch {
      return { ok: false, error: 'Network error during login' };
    }
  };

  const registerAccount = async (payload: Record<string, unknown>) => {
    try {
      const res = await fetch('/api/v1/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'RapidAmbulance' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || 'Registration failed' };
      }
      if (data.sessionToken) setInMemorySessionToken(data.sessionToken);
      const u = data.user as AuthenticatedUser;
      setUser(u);
      return { ok: true, user: u };
    } catch {
      return { ok: false, error: 'Network error during registration' };
    }
  };

  const loginWithGoogle = async () => {
    try {
      await signInWithGoogle();
      const res = await authFetch('/api/v1/auth/sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || 'Google sign-in sync failed' };
      }
      const u = data.user as AuthenticatedUser;
      setUser(u);
      return { ok: true, user: u };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in cancelled or failed';
      return { ok: false, error: msg };
    }
  };

  const claimSuperAdmin = async (payload?: { email: string; password: string; fullName: string }) => {
    try {
      const res = await authFetch('/api/v1/auth/claim-super-admin', {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || 'Super Admin setup failed' };
      }
      if (data.sessionToken) setInMemorySessionToken(data.sessionToken);
      const u = data.user as AuthenticatedUser;
      setUser(u);
      setNeedsSuperAdminSetup(false);
      return { ok: true, user: u };
    } catch {
      return { ok: false, error: 'Failed to claim Super Admin' };
    }
  };

  const logout = async () => {
    await signOutAll();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        loading,
        needsSuperAdminSetup,
        refreshSession,
        loginWithPassword,
        registerAccount,
        loginWithGoogle,
        claimSuperAdmin,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
