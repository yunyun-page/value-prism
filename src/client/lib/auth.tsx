import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, fetchJson } from './api';
import { useI18n } from './i18n';

export interface AuthUser {
  userId: string;
  email: string;
  displayName: string;
  tier: 'free' | 'pro';
}

export type AuthMode = 'demo' | 'verified';

interface AuthContextValue {
  authenticated: boolean;
  user: AuthUser | null;
  geminiEnabled: boolean;
  authMode: AuthMode;
  watchlistFigis: Set<string>;
  /** Last auth/watchlist request failure message, surfaced instead of failing silently. */
  authError: string | null;
  signInAsTier: (tier: 'free' | 'pro') => Promise<void>;
  signOut: () => Promise<void>;
  toggleWatchlist: (figi: string) => Promise<void>;
  refreshAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  authenticated: false,
  user: null,
  geminiEnabled: false,
  authMode: 'verified',
  watchlistFigis: new Set(),
  authError: null,
  signInAsTier: async () => {},
  signOut: async () => {},
  toggleWatchlist: async () => {},
  refreshAuth: async () => {},
});

interface MeResponse {
  authenticated?: boolean;
  user?: AuthUser | null;
  geminiEnabled?: boolean;
  authMode?: AuthMode;
  signInUrl?: string | null;
}

function isSafeRedirectUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [geminiEnabled, setGeminiEnabled] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('verified');
  const [signInUrl, setSignInUrl] = useState<string | null>(null);
  const [watchlistFigis, setWatchlistFigis] = useState<Set<string>>(new Set());
  const [authError, setAuthError] = useState<string | null>(null);

  const refreshAuth = useCallback(async () => {
    try {
      const me = await fetchJson<MeResponse>('/api/auth/me');
      const isAuthed = Boolean(me.authenticated);
      setAuthenticated(isAuthed);
      setUser(me.user ?? null);
      setGeminiEnabled(Boolean(me.geminiEnabled));
      setAuthMode(me.authMode === 'demo' ? 'demo' : 'verified');
      setSignInUrl(isSafeRedirectUrl(me.signInUrl) ? me.signInUrl : null);
      setAuthError(null);

      if (isAuthed) {
        const wl = await fetchJson<{ figis?: string[] }>('/api/watchlist');
        setWatchlistFigis(new Set(wl.figis ?? []));
      } else {
        setWatchlistFigis(new Set());
      }
    } catch (err) {
      // Surface connectivity/auth failures instead of silently staying a guest.
      setAuthError(err instanceof Error ? err.message : t('auth.error.unreachable'));
    }
  }, [t]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const attemptSignInAsTier = useCallback(
    async (tier: 'free' | 'pro'): Promise<boolean> => {
      try {
        if (authMode === 'demo') {
          // Local development only: cycle demo identities for quick testing.
          const email = tier === 'pro' ? 'pro.analyst@valueprism.app' : 'free.member@valueprism.app';
          const displayName = tier === 'pro' ? 'Pro Analyst' : 'Free Member';
          await fetchJson('/api/auth/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, displayName, tier }),
          });
        } else {
          // Production: never submit unverified demo emails. Rely on the edge identity
          // assertion (e.g. Cloudflare Access) or redirect to the configured IdP sign-in URL.
          await fetchJson('/api/auth/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tier }),
          });
        }
      } catch (err) {
        if (
          authMode === 'verified' &&
          err instanceof ApiError &&
          (err.status === 401 || err.status === 403) &&
          isSafeRedirectUrl(signInUrl)
        ) {
          window.location.assign(signInUrl);
          return false;
        }
        setAuthError(err instanceof Error ? err.message : t('auth.error.signInFailed'));
        return false;
      }
      await refreshAuth();
      return true;
    },
    [authMode, refreshAuth, signInUrl, t],
  );

  const signInAsTier = useCallback(
    async (tier: 'free' | 'pro') => {
      await attemptSignInAsTier(tier);
    },
    [attemptSignInAsTier],
  );

  const signOut = useCallback(async () => {
    try {
      await fetchJson('/api/auth/session', { method: 'DELETE' });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t('auth.error.signOutFailed'));
      return;
    }
    await refreshAuth();
  }, [refreshAuth, t]);

  const toggleWatchlist = useCallback(
    async (figi: string) => {
      try {
        if (!authenticated) {
          const signedIn = await attemptSignInAsTier('free');
          if (!signedIn) return;
        }
        const isSaved = watchlistFigis.has(figi);
        const data = await fetchJson<{ figis?: string[] }>(`/api/watchlist/${encodeURIComponent(figi)}`, {
          method: isSaved ? 'DELETE' : 'POST',
        });
        setWatchlistFigis(new Set(data.figis ?? []));
        setAuthError(null);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : t('auth.error.watchlistFailed'));
      }
    },
    [attemptSignInAsTier, authenticated, watchlistFigis, t],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      authenticated,
      user,
      geminiEnabled,
      authMode,
      watchlistFigis,
      authError,
      signInAsTier,
      signOut,
      toggleWatchlist,
      refreshAuth,
    }),
    [
      authenticated,
      user,
      geminiEnabled,
      authMode,
      watchlistFigis,
      authError,
      signInAsTier,
      signOut,
      toggleWatchlist,
      refreshAuth,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
