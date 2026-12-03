import { useCallback, useEffect, useState } from 'react';

import { createSession, getSession, type SessionInfo } from './api';

export function useSession() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getSession()
      .then((value) => { if (active) setSession(value); })
      .catch(() => undefined)
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);

  const create = useCallback(async (nickname: string): Promise<boolean> => {
    const clean = nickname.trim().slice(0, 20);
    if (!clean) {
      setError('Введите никнейм');
      return false;
    }
    try {
      const created = await createSession(clean);
      setSession(created);
      setError(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти');
      return false;
    }
  }, []);

  return { session, ready, error, create };
}
