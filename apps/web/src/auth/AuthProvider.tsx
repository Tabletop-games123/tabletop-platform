import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import type { PublicProfile } from '@tabletop/shared';

import { getAuthUser } from '../network/api';

interface AuthContextValue {
  user: PublicProfile | null;
  loading: boolean;
  refresh: () => Promise<void>;
  updateUser: (user: PublicProfile | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const next = await getAuthUser();
      if (requestId.current === id) setUser(next);
    } catch {
      if (requestId.current === id) setUser(null);
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const updateUser = useCallback((next: PublicProfile | null) => {
    setUser(next);
  }, []);

  const value = useMemo(
    () => ({ user, loading, refresh, updateUser }),
    [user, loading, refresh, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext) ?? {
    user: null,
    loading: false,
    refresh: async () => undefined,
    updateUser: () => undefined,
  };
}
