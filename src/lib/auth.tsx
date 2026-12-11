import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { getMyRole, type Role } from './api';
import { getSupabase } from './supabase';

type AuthState = {
  loading: boolean;
  session: Session | null;
  // null while signed out, while roleLoading, or when the lookup failed.
  role: Role | null;
  roleLoading: boolean;
  refreshRole: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

// A role lookup result, tagged with the user it was fetched for (role null = failed).
type FetchedRole = { userId: string; role: Role | null };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [fetchedRole, setFetchedRole] = useState<FetchedRole | null>(null);
  // The user the provider currently belongs to; role results for anyone else are dropped.
  const currentUser = useRef<string | null>(null);
  const userId = session?.user.id ?? null;
  const current = fetchedRole && fetchedRole.userId === userId ? fetchedRole : null;

  useEffect(() => {
    const { data } = getSupabase().auth.onAuthStateChange((_event, next) => {
      const nextUser = next?.user.id ?? null;
      if (nextUser !== currentUser.current) {
        currentUser.current = nextUser;
        setFetchedRole(null);
      }
      setSession(next);
      setLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const loadRole = useCallback(async (forUser: string) => {
    let role: Role | null = null;
    try {
      role = await getMyRole(forUser);
    } catch {
      role = null;
    }
    if (currentUser.current === forUser) setFetchedRole({ userId: forUser, role });
  }, []);

  useEffect(() => {
    if (userId) loadRole(userId);
  }, [userId, loadRole]);

  const refreshRole = useCallback(async () => {
    if (userId) await loadRole(userId);
  }, [userId, loadRole]);

  const signOut = useCallback(async () => {
    currentUser.current = null;
    setFetchedRole(null);
    // Local scope clears this device's session even when offline.
    await getSupabase().auth.signOut({ scope: 'local' });
  }, []);

  return (
    <AuthContext.Provider
      value={{
        loading,
        session,
        role: current?.role ?? null,
        roleLoading: !!userId && !current,
        refreshRole,
        signOut,
      }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
