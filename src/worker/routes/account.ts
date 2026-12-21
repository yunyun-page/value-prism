import {
  deriveUserId,
  isProductionEnvironment,
  ProductionSecretError,
  resolveSessionSecret,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from '../lib/auth';
import { getAuthenticatedUser, resolveRequestedTier } from '../lib/requestAuth';
import { isGeminiEnabled } from '../services/gemini/runtime';
import { AuthSessionBodySchema } from '../schemas';
import { repoOf, type ApiApp } from './helpers';

export function registerAccountRoutes(app: ApiApp): void {
  app.get('/api/auth/me', async (c) => {
    const geminiEnabled = isGeminiEnabled(c.env);
    const user = await getAuthenticatedUser(c);
    if (!user) {
      return c.json({
        authenticated: false,
        user: null,
        geminiEnabled,
      });
    }
    return c.json({
      authenticated: true,
      user,
      geminiEnabled,
    });
  });

  app.post('/api/auth/session', async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = AuthSessionBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'Invalid session request', issues: parsed.error.issues }, 400);
    }

    let sessionSecret: string;
    try {
      sessionSecret = resolveSessionSecret(c.env);
    } catch (error) {
      if (error instanceof ProductionSecretError) {
        return c.json({ error: error.message, code: 'SESSION_SECRET_REQUIRED' }, 503);
      }
      throw error;
    }

    // Pro tier is never self-service: allowlist-gated (or demo identity outside production).
    const tierResolution = resolveRequestedTier(c.env, parsed.data.tier, parsed.data.email);
    const tier = tierResolution.tier;
    const email = parsed.data.email.toLowerCase();
    const userId = await deriveUserId(email);
    const repo = repoOf(c);
    await repo.upsertUser({
      id: userId,
      email,
      displayName: parsed.data.displayName,
      tier,
    });

    const token = await signSessionToken({ userId, email, displayName: parsed.data.displayName, tier }, sessionSecret);

    const secureFlag = isProductionEnvironment(c.env) ? '; Secure' : '';
    c.header(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secureFlag}`,
    );

    return c.json({
      authenticated: true,
      user: { userId, email, displayName: parsed.data.displayName, tier },
      tierRequested: parsed.data.tier,
      tierDowngraded: tierResolution.downgraded,
    });
  });

  app.delete('/api/auth/session', (c) => {
    const secureFlag = isProductionEnvironment(c.env) ? '; Secure' : '';
    c.header('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`);
    return c.json({ authenticated: false, user: null });
  });

  app.get('/api/watchlist', async (c) => {
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ authenticated: false, figis: [] });
    const repo = repoOf(c);
    const figis = await repo.getWatchlistFigis(user.userId);
    return c.json({ authenticated: true, figis });
  });

  app.post('/api/watchlist/:figi', async (c) => {
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ error: 'Sign in required to save Watchlist items', code: 'AUTH_REQUIRED' }, 401);
    const repo = repoOf(c);
    const ok = await repo.addWatchlistItem(user.userId, c.req.param('figi'));
    if (!ok) return c.json({ error: 'Security not found in developed universe' }, 404);
    const figis = await repo.getWatchlistFigis(user.userId);
    return c.json({ saved: true, figis });
  });

  app.delete('/api/watchlist/:figi', async (c) => {
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ error: 'Sign in required', code: 'AUTH_REQUIRED' }, 401);
    const repo = repoOf(c);
    await repo.removeWatchlistItem(user.userId, c.req.param('figi'));
    const figis = await repo.getWatchlistFigis(user.userId);
    return c.json({ removed: true, figis });
  });
}
