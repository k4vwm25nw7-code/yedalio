import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { getMyRole, type Role } from './api';
import { getSupabase } from './supabase';

type AuthState = {
  loading: boolean;
  session: Session | null;
  role: Role | null;
  refreshRole: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [fetchedRole, setFetchedRole] = useState<{ userId: string; role: Role } | null>(null);
  const userId = session?.user.id ?? null;
  const role = fetchedRole && fetchedRole.userId === userId ? fetchedRole.role : null;

  useEffect(() => {
    const { data } = getSupabase().auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    getMyRole(userId).then(
      (r) => active && setFetchedRole({ userId, role: r }),
      () => active && setFetchedRole(null),
    );
    return () => {
      active = false;
    };
  }, [userId]);

  const refreshRole = useCallback(async () => {
    if (userId) setFetchedRole({ userId, role: await getMyRole(userId) });
  }, [userId]);

  const signOut = useCallback(async () => {
    // Local scope clears this device's session even when offline.
    await getSupabase().auth.signOut({ scope: 'local' });
  }, []);

  return (
    <AuthContext.Provider value={{ loading, session, role, refreshRole, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
