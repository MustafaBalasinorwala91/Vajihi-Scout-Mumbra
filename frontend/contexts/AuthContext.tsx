import React, { createContext, useState, useContext, useEffect, useCallback, useRef, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { registerForPushNotifications } from '../services/notificationService';
interface User {
  user_id: string;
  username: string;
  its_no?: string;
  name: string;
  phone?: string;
  email_id?: string;
  picture?: string;
  role: string;
  tag?: string;
  badge?: string;
  age?: string;
  birth_date?: string;
  parent_contact?: string;
  full_address?: string | null;
  instrument?: string;
  joining_year?: string;
  profile_complete?: boolean;
  profile_issues?: string[];
  permissions?: {
    attendance: boolean;
    inventory: boolean;
    fees: boolean;
    uniforms: boolean;
    members: boolean;
  };
}
type Permission = keyof NonNullable<User['permissions']>;
interface AuthContextType {
  user: User | null;
  loading: boolean;
  isAuthenticated: boolean;
  setUser: (user: User | null) => void;
  saveUser: (user: User, token: string) => Promise<void>;
  syncProfile: (user: User, token: string) => Promise<void>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
  hasPermission: (permission: Permission) => boolean;
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);
const KEYS = ['user', 'session_token'];
function validUser(value: unknown): value is User {
  if (!value || typeof value !== 'object') return false;
  const u = value as Partial<User>;
  return typeof u.user_id === 'string' && !!u.user_id && typeof u.username === 'string' && typeof u.name === 'string' && typeof u.role === 'string';
}
async function authRequest(path: string, token: string, method = 'GET') {
  const base = process.env.EXPO_PUBLIC_BACKEND_URL?.trim().replace(/\/+$/, '').replace(/\/api$/, '');
  if (!base || !/^https?:\/\//i.test(base)) throw new Error('Backend URL is not configured');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${base}/api/auth/${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, signal: controller.signal,
    });
    const data: unknown = path === 'me' && response.ok ? await response.json() : null;
    return { status: response.status, ok: response.ok, data };
  } finally { clearTimeout(timer); }
}
async function registerPushTokenForSession(
  sessionToken: string,
  expoToken: string
) {
  const base = process.env.EXPO_PUBLIC_BACKEND_URL
    ?.trim()
    .replace(/\/+$/, '')
    .replace(/\/api$/, '');

  if (!base || !/^https?:\/\//i.test(base)) return;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(
      `${base}/api/notifications/register-token`,
      {
        method: 'POST',
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          expo_push_token: expoToken,
        }),
        signal: controller.signal,
      }
    );

    if (!response.ok && __DEV__) {
      console.warn(
        'Push token registration failed:',
        response.status
      );
    }
  } finally {
    clearTimeout(timer);
  }
}
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasSession, setHasSession] = useState(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const enqueue = useCallback((work: () => Promise<void>) => {
    const next = queue.current.then(work);
    queue.current = next.catch(() => { });
    return next;
  }, []);
  const setUser = useCallback((value: User | null) => setUserState(value), []);
  const saveUser = useCallback((userData: User, token: string) => enqueue(async () => {
    if (!validUser(userData) || typeof token !== 'string' || !token.trim()) throw new Error('Invalid login response');
    try {
      await AsyncStorage.multiSet([['user', JSON.stringify(userData)], ['session_token', token]]);
    } catch (error) {
      setUserState(null); setHasSession(false);
      await AsyncStorage.multiRemove(KEYS).catch(() => { });
      throw error;
    }
    setHasSession(true); setUserState(userData); setLoading(false);
  }), [enqueue]);
  // Save the profile response only if the session which sent the request is
  // still active. A late response must never restore a logged-out account.
  const syncProfile = useCallback((userData: User, expectedToken: string) => enqueue(async () => {
    if (!validUser(userData) || userData.profile_complete !== true) throw new Error('Invalid profile response');
    const [storedUser, storedToken] = await AsyncStorage.multiGet(KEYS);
    if (!expectedToken || storedToken[1] !== expectedToken) throw new Error('Session changed');
    const cached: unknown = storedUser[1] ? JSON.parse(storedUser[1]) : null;
    if (!validUser(cached) || cached.user_id !== userData.user_id) throw new Error('Session changed');
    await AsyncStorage.setItem('user', JSON.stringify(userData));
    setUserState(userData);
  }), [enqueue]);
  const checkAuth = useCallback(() => enqueue(async () => {
    try {
      const entries = await AsyncStorage.multiGet(KEYS);
      const stored = entries[0][1];
      const token = entries[1][1];
      if (!token?.trim()) {
        setUserState(null); setHasSession(false);
        await AsyncStorage.multiRemove(KEYS);
        return;
      }
      let cached: User | null = null;
      try { const parsed: unknown = stored ? JSON.parse(stored) : null; if (validUser(parsed)) cached = parsed; } catch { /* Ignore malformed cache. */ }
      setHasSession(true); setUserState(cached);
      const response = await authRequest('me', token);
      if (response.status === 401 || response.status === 403) {
        setUserState(null); setHasSession(false);
        await AsyncStorage.multiRemove(KEYS);
      } else if (response.ok && validUser(response.data)) {
        setUserState(response.data);
        await AsyncStorage.setItem('user', JSON.stringify(response.data));
      }
      // Other failures retain the cached profile; the server still authorizes every protected request.
    } catch { if (__DEV__) console.warn('Session verification or storage unavailable.'); }
    finally { setLoading(false); }
  }), [enqueue]);
  const logout = useCallback(async () => {
    let token: string | null = null;
    await enqueue(async () => {
      setUserState(null); setHasSession(false); setLoading(false);
      try { token = await AsyncStorage.getItem('session_token'); }
      finally { await AsyncStorage.multiRemove(KEYS); }
    });
    if (token) {
      try {
        const response = await authRequest('logout', token, 'POST');
        if (!response.ok && response.status !== 401 && __DEV__) console.warn('Remote session revocation was not confirmed.');
      } catch { if (__DEV__) console.warn('Remote session revocation was not confirmed.'); }
    }
  }, [enqueue]);
  const isAuthenticated = hasSession && !!user;
  const hasPermission = useCallback((permission: Permission) => {
    if (!isAuthenticated || !user) return false;
    return user.role === 'admin' || user.permissions?.[permission] === true;
  }, [isAuthenticated, user]);
  useEffect(() => { void checkAuth(); }, [checkAuth]);
  const userId = user?.user_id;

  useEffect(() => {
    if (loading || !isAuthenticated || !userId) return;

    let cancelled = false;

    void (async () => {
      try {
        const expectedSession = await AsyncStorage.getItem(
          'session_token'
        );

        if (!expectedSession || cancelled) return;

        const expoToken = await registerForPushNotifications();

        if (!expoToken || cancelled) return;

        await enqueue(async () => {
          const currentSession = await AsyncStorage.getItem(
            'session_token'
          );

          if (
            cancelled ||
            currentSession !== expectedSession
          ) {
            return;
          }

          await registerPushTokenForSession(
            expectedSession,
            expoToken
          );
        });
      } catch {
        if (__DEV__) {
          console.warn('Push registration unavailable.');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loading, isAuthenticated, userId, enqueue]);
  return <AuthContext.Provider value={{ user, loading, isAuthenticated, setUser, saveUser, syncProfile, logout, checkAuth, hasPermission }}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
