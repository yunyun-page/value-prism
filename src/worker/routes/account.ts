import { sanitizeSignInUrl } from '../lib/accessJwt';
import {
  deriveUserId,
  isProductionEnvironment,
  ProductionSecretError,
  resolveSessionSecret,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from '../lib/auth';
import { getAuthenticatedUser, resolveProductionIdentity, resolveRequestedTier } from '../lib/requestAuth';
import { isGeminiEnabled } from '../services/gemini/runtime';
import { AuthSessionBodySchema, PortfolioImportBodySchema, SavedScreensBodySchema } from '../schemas';
import { parsePortfolioCsv } from '@/shared/portfolioCsv';
import { buildPortfolioResponse, resolvePortfolioRows } from '../services/portfolio';
import { portsOf, type ApiApp, type ApiContext } from './helpers';

/** Benchmark Track A8: best-effort per-client request budget for credential-ish endpoints. */
const AUTH_RATE_LIMIT_PER_MINUTE = 30;
const rateBuckets = new Map<string, { minute: number; count: number }>();

function checkAuthRateLimit(c: ApiContext): boolean {
  const ipHeader = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for');
  if (!ipHeader) {
    // No edge client identifier (local dev / direct tests): keep the gate best-effort.
    return true;
  }
  const ip = ipHeader;
  const minute = Math.floor(Date.now() / 60_000);
  const bucket = rateBuckets.get(ip);
  if (!bucket || bucket.minute !== minute) {
    rateBuckets.set(ip, { minute, count: 1 });
    return true;
  }
  bucket.count += 1;
  if (bucket.count > AUTH_RATE_LIMIT_PER_MINUTE) {
    return false;
  }
  return true;
}

export function registerAccountRoutes(app: ApiApp): void {
  app.get('/api/auth/me', async (c) => {
    const geminiEnabled = isGeminiEnabled(c.env);
    const production = isProductionEnvironment(c.env);
    const authMode = production ? 'verified' : 'demo';
    const signInUrl = production ? sanitizeSignInUrl(c.env?.CF_ACCESS_LOGIN_URL) : null;
    const user = await getAuthenticatedUser(c);
    if (!user) {
      return c.json({
        authenticated: false,
        user: null,
        geminiEnabled,
        authMode,
        signInUrl,
      });
    }
    return c.json({
      authenticated: true,
      user,
      geminiEnabled,
      authMode,
      signInUrl,
    });
  });

  app.post('/api/auth/session', async (c) => {
    if (!checkAuthRateLimit(c)) {
      return c.json({ error: 'Too many session requests from this client', code: 'RATE_LIMITED' }, 429);
    }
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

    const production = isProductionEnvironment(c.env);
    let email: string;
    let displayName: string;

    if (production) {
      // Production fail-closed: require a cryptographically verified identity assertion
      // before checking PRO_TIER_EMAILS, touching the users table, or minting a cookie.
      const identityResult = await resolveProductionIdentity(c);
      if (!identityResult.ok) {
        return c.json({ error: identityResult.error, code: identityResult.code }, identityResult.status);
      }
      email = identityResult.identity.email;
      const hasExplicitDisplayName =
        typeof raw === 'object' &&
        raw !== null &&
        typeof (raw as Record<string, unknown>).displayName === 'string' &&
        ((raw as Record<string, unknown>).displayName as string).trim().length > 0;
      displayName =
        identityResult.identity.displayName ??
        (hasExplicitDisplayName ? parsed.data.displayName : email.split('@')[0].slice(0, 60));
    } else {
      // Passwordless demo sign-in is restricted strictly to non-production environments.
      // Benchmark Track A8: an empty or partial body must never fall back to seeded
      // demo identities — require the caller to state email and displayName explicitly.
      if (
        typeof raw !== 'object' ||
        raw === null ||
        typeof (raw as Record<string, unknown>).email !== 'string' ||
        ((raw as Record<string, unknown>).email as string).trim().length === 0 ||
        typeof (raw as Record<string, unknown>).displayName !== 'string' ||
        ((raw as Record<string, unknown>).displayName as string).trim().length === 0
      ) {
        return c.json({ error: 'Demo sign-in requires explicit email and displayName', code: 'MISSING_SESSION_FIELDS' }, 400);
      }
      email = parsed.data.email.trim().toLowerCase();
      displayName = parsed.data.displayName;
    }

    // Pro tier is never self-service: allowlist-gated (using the verified email claim in production).
    const tierResolution = resolveRequestedTier(c.env, parsed.data.tier, email);
    const tier = tierResolution.tier;
    const userId = await deriveUserId(email);
    const { users } = portsOf(c);
    await users.upsertUser({
      id: userId,
      email,
      displayName,
      tier,
    });

    const token = await signSessionToken({ userId, email, displayName, tier }, sessionSecret);

    const secureFlag = production ? '; Secure' : '';
    c.header(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secureFlag}`,
    );

    return c.json({
      authenticated: true,
      user: { userId, email, displayName, tier },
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
    const { users } = portsOf(c);
    const figis = await users.getWatchlistFigis(user.userId);
    return c.json({ authenticated: true, figis });
  });

  app.post('/api/watchlist/:figi', async (c) => {
    if (!checkAuthRateLimit(c)) {
      return c.json({ error: 'Too many Watchlist requests from this client', code: 'RATE_LIMITED' }, 429);
    }
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ error: 'Sign in required to save Watchlist items', code: 'AUTH_REQUIRED' }, 401);
    const { users } = portsOf(c);
    const ok = await users.addWatchlistItem(user.userId, c.req.param('figi'));
    if (!ok) return c.json({ error: 'Security not found in developed universe' }, 404);
    const figis = await users.getWatchlistFigis(user.userId);
    return c.json({ saved: true, figis });
  });

  app.delete('/api/watchlist/:figi', async (c) => {
    if (!checkAuthRateLimit(c)) {
      return c.json({ error: 'Too many Watchlist requests from this client', code: 'RATE_LIMITED' }, 429);
    }
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ error: 'Sign in required', code: 'AUTH_REQUIRED' }, 401);
    const { users } = portsOf(c);
    await users.removeWatchlistItem(user.userId, c.req.param('figi'));
    const figis = await users.getWatchlistFigis(user.userId);
    return c.json({ removed: true, figis });
  });

  // Track B6: saved screener screens (per signed-in user; share URL is the screener query slug).
  app.get('/api/screener/screens', async (c) => {
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ authenticated: false, screens: [] });
    const { users } = portsOf(c);
    const screens = await users.getSavedScreens(user.userId);
    return c.json({ authenticated: true, screens });
  });

  app.put('/api/screener/screens', async (c) => {
    if (!checkAuthRateLimit(c)) {
      return c.json({ error: 'Too many saved-screen requests from this client', code: 'RATE_LIMITED' }, 429);
    }
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ error: 'Sign in required to save screens', code: 'AUTH_REQUIRED' }, 401);
    const raw = await c.req.json().catch(() => ({}));
    const parsed = SavedScreensBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'Invalid saved screens payload', issues: parsed.error.issues }, 400);
    }
    const { users } = portsOf(c);
    const screens = await users.setSavedScreens(user.userId, parsed.data.screens);
    return c.json({ saved: true, screens });
  });

  // Track B2: Portfolio Tracker (CSV holdings import → positions + virtual X-Ray allocation).
  app.get('/api/portfolio', async (c) => {
    const user = await getAuthenticatedUser(c);
    if (!user) {
      return c.json({ authenticated: false, positions: [], virtualAllocations: [], equityCurve: [] });
    }
    const ports = portsOf(c);
    const rows = await ports.users.getPortfolioPositions(user.userId);
    const enriched = await buildPortfolioResponse(ports, rows);
    return c.json({ authenticated: true, ...enriched });
  });

  app.put('/api/portfolio/positions', async (c) => {
    if (!checkAuthRateLimit(c)) {
      return c.json({ error: 'Too many portfolio requests from this client', code: 'RATE_LIMITED' }, 429);
    }
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ error: 'Sign in required to save portfolio positions', code: 'AUTH_REQUIRED' }, 401);
    const raw = await c.req.json().catch(() => ({}));
    const parsed = PortfolioImportBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'Invalid portfolio payload', issues: parsed.error.issues }, 400);
    }
    const ports = portsOf(c);
    let rows: Array<{ ticker: string; shares: number; costBasis?: number }> = [];
    const errors: string[] = [];
    if (typeof parsed.data.csv === 'string') {
      const parsedCsv = parsePortfolioCsv(parsed.data.csv);
      rows = parsedCsv.rows;
      errors.push(...parsedCsv.errors);
      if (rows.length === 0 && errors.length > 0) {
        return c.json({ error: errors[0], issues: errors }, 400);
      }
    } else if (parsed.data.positions) {
      rows = parsed.data.positions.map((p) => ({
        ticker: p.ticker.trim().toUpperCase(),
        shares: p.shares,
        ...(p.costBasis !== undefined ? { costBasis: p.costBasis } : {}),
      }));
    }
    const { resolved, unrecognized } = await resolvePortfolioRows(ports, rows);
    const stored = await ports.users.replacePortfolioPositions(user.userId, resolved);
    const enriched = await buildPortfolioResponse(ports, stored);
    return c.json({ saved: true, ...enriched, unrecognized, errors });
  });

  // Track B1: Watchlist price alerts (MVP storage + CRUD; delivery runs in the batch).
  app.get('/api/alerts', async (c) => {
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ error: 'Sign in required', code: 'AUTH_REQUIRED' }, 401);
    const { users } = portsOf(c);
    const alerts = await users.getWatchlistAlerts(user.userId);
    return c.json({ alerts });
  });

  app.post('/api/alerts', async (c) => {
    if (!checkAuthRateLimit(c)) {
      return c.json({ error: 'Too many alert requests from this client', code: 'RATE_LIMITED' }, 429);
    }
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ error: 'Sign in required', code: 'AUTH_REQUIRED' }, 401);
    const raw = await c.req.json().catch(() => ({}));
    const body = raw as {
      shareClassFigi?: unknown;
      alertType?: unknown;
      threshold?: unknown;
      currency?: unknown;
    };
    if (
      typeof body.shareClassFigi !== 'string' ||
      body.shareClassFigi.trim().length === 0 ||
      (body.alertType !== 'price_above' && body.alertType !== 'price_below') ||
      typeof body.threshold !== 'number' ||
      !Number.isFinite(body.threshold) ||
      body.threshold <= 0
    ) {
      return c.json({ error: 'Invalid alert request: figi, type (price_above|price_below) and positive threshold are required' }, 400);
    }
    const { users } = portsOf(c);
    const ok = await users.addWatchlistAlert({
      id: crypto.randomUUID(),
      userId: user.userId,
      shareClassFigi: body.shareClassFigi.trim(),
      alertType: body.alertType,
      threshold: body.threshold,
      currency: typeof body.currency === 'string' ? body.currency : undefined,
    });
    if (!ok) return c.json({ error: 'Security not found in developed universe' }, 404);
    const alerts = await users.getWatchlistAlerts(user.userId);
    return c.json({ saved: true, alerts });
  });

  app.delete('/api/alerts/:alertId', async (c) => {
    if (!checkAuthRateLimit(c)) {
      return c.json({ error: 'Too many alert requests from this client', code: 'RATE_LIMITED' }, 429);
    }
    const user = await getAuthenticatedUser(c);
    if (!user) return c.json({ error: 'Sign in required', code: 'AUTH_REQUIRED' }, 401);
    const { users } = portsOf(c);
    const removed = await users.removeWatchlistAlert(c.req.param('alertId'), user.userId);
    return c.json({ removed });
  });
}
