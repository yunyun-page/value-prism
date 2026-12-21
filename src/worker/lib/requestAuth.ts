import type { Context } from 'hono';
import type { Env } from '../env';
import {
  extractSessionCookie,
  isProductionEnvironment,
  ProductionSecretError,
  resolveSessionSecret,
  verifySessionToken,
  type SessionUser,
} from './auth';

/**
 * Session-verification helper with production fail-closed semantics: when `ENVIRONMENT=production`
 * runs without `SESSION_SECRET`, every session verifies as unauthenticated instead of trusting
 * tokens forged with the local development fallback secret.
 */
export async function getAuthenticatedUser(c: Context<{ Bindings: Env }>): Promise<SessionUser | null> {
  try {
    const token = extractSessionCookie(c.req.header('cookie'));
    return await verifySessionToken(token, resolveSessionSecret(c.env));
  } catch (error) {
    if (error instanceof ProductionSecretError || error instanceof URIError) return null;
    throw error;
  }
}

/** Seeded demo Pro analyst — the only self-serve Pro identity outside production. */
export const DEMO_PRO_TIER_EMAIL = 'pro.analyst@valueprism.app';

/**
 * Prevents self-service Pro tier escalation: requests for `pro` are honored only for emails on the
 * `PRO_TIER_EMAILS` allowlist (or the seeded demo identity in non-production). Everyone else is
 * transparently downgraded to `free` instead of erroring, so tier claims stay honest.
 */
export function resolveRequestedTier(
  env: Env | undefined,
  requestedTier: 'free' | 'pro',
  email: string,
): { tier: 'free' | 'pro'; downgraded: boolean } {
  if (requestedTier !== 'pro') {
    return { tier: 'free', downgraded: false };
  }
  const normalizedEmail = email.trim().toLowerCase();
  const allowRaw = env?.PRO_TIER_EMAILS?.trim();
  if (allowRaw) {
    const allowed = allowRaw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .includes(normalizedEmail);
    return { tier: allowed ? 'pro' : 'free', downgraded: !allowed };
  }
  if (normalizedEmail === DEMO_PRO_TIER_EMAIL && !isProductionEnvironment(env)) {
    return { tier: 'pro', downgraded: false };
  }
  return { tier: 'free', downgraded: true };
}
