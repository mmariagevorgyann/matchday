import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { createDemoApi } from '../api/demo';
import { createHttpApi } from '../api/http';
import type { Api, Session, User } from '../api/types';
import { store } from '../lib/storage';

const SESSION_KEY = 'matchday-session';
const API_URL = process.env.EXPO_PUBLIC_API_URL;

interface SessionContext {
  api: Api & { reset?: () => void };
  session: Session | null;
  signIn(session: Session): void;
  signOut(): void;
  setUser(user: User): void;
  resetDemo(): void;
}

const Ctx = createContext<SessionContext | null>(null);

function readSession(): Session | null {
  try {
    const raw = store.get(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(readSession);

  const save = useCallback((s: Session | null) => {
    if (s) store.set(SESSION_KEY, JSON.stringify(s));
    else store.remove(SESSION_KEY);
    setSession(s);
  }, []);

  const signOut = useCallback(() => {
    save(null);
    queryClient.clear();
  }, [queryClient, save]);

  // Read the token from storage on every request, so the API object never goes stale.
  const api = useMemo<Api & { reset?: () => void }>(() => {
    const getToken = () => readSession()?.token ?? null;
    return API_URL
      ? createHttpApi(API_URL.replace(/\/$/, ''), { getToken, onUnauthorized: signOut })
      : createDemoApi({ store, getToken });
  }, [signOut]);

  const value = useMemo<SessionContext>(
    () => ({
      api,
      session,
      signIn: save,
      signOut,
      setUser: (user) => {
        const current = readSession();
        if (current) save({ ...current, user });
      },
      resetDemo: () => {
        api.reset?.();
        signOut();
      },
    }),
    [api, session, save, signOut],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
