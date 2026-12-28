import { useMemo, useSyncExternalStore } from 'react';

const KEY = 'calio_last_user';
const HAS_LOGGED_IN_KEY = 'calio_has_logged_in';

export function saveLastUser(email: string, provider: 'google' | 'email') {
  try {
    localStorage.setItem(KEY, JSON.stringify({ email, provider }));
    localStorage.setItem(HAS_LOGGED_IN_KEY, 'true');
  } catch {}
}

export function hasLoggedInBefore(): boolean {
  try {
    return localStorage.getItem(HAS_LOGGED_IN_KEY) === 'true';
  } catch {
    return false;
  }
}

export function getLastUser(): {
  email: string;
  provider: 'google' | 'email';
} | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearLastUser() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

const noopSubscribe = () => () => {};
function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Hydration-safe read of the remembered login (null/false during SSR, real values
 * on the client) — replaces the old "setState in useEffect on mount" pattern.
 */
export function useLastUser() {
  const raw = useSyncExternalStore(
    noopSubscribe,
    () => readRaw(KEY),
    () => null,
  );
  const hasPreviousLogin = useSyncExternalStore(
    noopSubscribe,
    () => readRaw(HAS_LOGGED_IN_KEY) === 'true',
    () => false,
  );
  const lastUser = useMemo<{
    email: string;
    provider: 'google' | 'email';
  } | null>(() => {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }, [raw]);
  return { lastUser, hasPreviousLogin };
}
