export interface Form4Transaction {
  executiveName: string;
  transactionCode: 'P' | 'S' | 'M' | 'A';
  shares: number;
  pricePerShare: number;
  transactionDate: string; // YYYY-MM-DD
}

export interface Form4ClusterSignal {
  detected: boolean;
  distinctExecutives: string[];
  totalPurchaseValueUsd: number;
  windowDays: number;
}

export interface XbrlFactPoint {
  end: string;
  fy?: number;
  val: number;
  form?: string;
}

/**
 * Simple deterministic token bucket enforcing <= 8 req/sec (safety margin under SEC 10 req/sec limit).
 */
export class SecRateLimiter {
  private tokens: number;
  private lastRefillMs: number;

  constructor(
    private readonly maxTokensPerSec = 8,
    private readonly nowFn: () => number = () => Date.now(),
  ) {
    this.tokens = maxTokensPerSec;
    this.lastRefillMs = nowFn();
  }

  tryAcquire(): boolean {
    const now = this.nowFn();
    const elapsedSec = (now - this.lastRefillMs) / 1000;
    if (elapsedSec > 0) {
      this.tokens = Math.min(this.maxTokensPerSec, this.tokens + elapsedSec * this.maxTokensPerSec);
      this.lastRefillMs = now;
    }
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }

  async acquire(
    sleepFn: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ): Promise<void> {
    while (!this.tryAcquire()) {
      await sleepFn(Math.max(25, Math.ceil(1_000 / this.maxTokensPerSec)));
    }
  }
}

/**
 * Detects SEC Form 4 Insider Cluster Buying: >= 3 distinct executives executing
 * open-market purchases ('P') within a rolling 30-day window.
 */
export function detectForm4ClusterBuying(
  transactions: Form4Transaction[],
  windowDays = 30,
): Form4ClusterSignal {
  const purchases = transactions
    .filter((t) => t.transactionCode === 'P' && t.shares > 0)
    .sort((a, b) => Date.parse(a.transactionDate) - Date.parse(b.transactionDate));

  let bestExecs: string[] = [];
  let bestValue = 0;

  for (let i = 0; i < purchases.length; i += 1) {
    const startMs = Date.parse(purchases[i].transactionDate);
    const endMs = startMs + windowDays * 86_400_000;
    const execSet = new Set<string>();
    let totalVal = 0;

    for (let j = i; j < purchases.length; j += 1) {
      const tMs = Date.parse(purchases[j].transactionDate);
      if (tMs > endMs) break;
      execSet.add(purchases[j].executiveName.trim().toLowerCase());
      totalVal += purchases[j].shares * purchases[j].pricePerShare;
    }

    if (execSet.size > bestExecs.length) {
      bestExecs = Array.from(execSet);
      bestValue = totalVal;
    }
  }

  return {
    detected: bestExecs.length >= 3,
    distinctExecutives: bestExecs,
    totalPurchaseValueUsd: Math.round(bestValue),
    windowDays,
  };
}

/**
 * Extracts XBRL companyfacts time series strictly ordered by `end` date (never `fy`).
 */
export function extractXbrlTimeSeriesByEndDate(facts: XbrlFactPoint[]): Array<{ endDate: string; value: number }> {
  const byEnd = new Map<string, number>();
  for (const f of facts) {
    if (!f.end) continue;
    byEnd.set(f.end, f.val);
  }
  return Array.from(byEnd.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([endDate, value]) => ({ endDate, value }));
}

export async function fetchSecSubmissions(
  cik10: string,
  userAgent: string,
  limiter: SecRateLimiter,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  if (!userAgent || !userAgent.includes('@')) {
    throw new Error('SEC EDGAR requires a declared User-Agent header with contact email.');
  }
  if (!limiter.tryAcquire()) {
    throw new Error('SEC EDGAR rate limit exceeded (<= 8 req/sec guard).');
  }
  const padded = cik10.replace(/\D/g, '').padStart(10, '0');
  const res = await fetchImpl(`https://data.sec.gov/submissions/CIK${padded}.json`, {
    headers: { 'User-Agent': userAgent, Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`SEC EDGAR HTTP ${res.status}`);
  }
  return res.json();
}

export const US_UNIVERSE_CIK_MAP: Record<string, string> = {
  MU: '0000723125',
  CSCO: '0000858877',
  VZ: '0000732712',
  JPM: '0000019617',
  CVX: '0000093410',
  GM: '0001467858',
  TEVA: '0000818686',
};

const PRIORITY_SEC_FORMS = new Set(['10-K', '10-Q', '8-K', '20-F', '6-K', '4']);

export interface NormalizedSecFiling {
  accessionNumber: string;
  ticker: string;
  cik10: string;
  form: string;
  filingDate: string;
  description: string;
  sourceUrl: string;
}

/**
 * Queries data.sec.gov/submissions/CIK{10}.json for universe US/ADR issuers
 * while strictly enforcing declared User-Agent and <= 8 req/sec token bucket.
 */
export async function fetchUniverseSecFilings(
  userAgent: string,
  tickers: string[],
  limiter: SecRateLimiter = new SecRateLimiter(8),
  fetchImpl: typeof fetch = fetch,
  maxPerIssuer = 3,
): Promise<NormalizedSecFiling[]> {
  const results: NormalizedSecFiling[] = [];

  for (const rawTicker of tickers) {
    const ticker = rawTicker.toUpperCase();
    const cik10 = US_UNIVERSE_CIK_MAP[ticker];
    if (!cik10) continue;

    const payload = (await fetchSecSubmissions(cik10, userAgent, limiter, fetchImpl)) as {
      filings?: {
        recent?: {
          accessionNumber?: string[];
          form?: string[];
          filingDate?: string[];
          primaryDocDescription?: string[];
        };
      };
    };

    const recent = payload.filings?.recent;
    if (!recent?.form || !recent.accessionNumber || !recent.filingDate) continue;

    let count = 0;
    for (let i = 0; i < recent.form.length && count < maxPerIssuer; i += 1) {
      const form = recent.form[i];
      if (!PRIORITY_SEC_FORMS.has(form)) continue;
      const acc = recent.accessionNumber[i];
      const cikPath = String(Number(cik10));
      const accessionPath = acc.replace(/-/g, '');
      results.push({
        accessionNumber: acc,
        ticker,
        cik10,
        form,
        filingDate: recent.filingDate[i],
        description: recent.primaryDocDescription?.[i] || `SEC Form ${form}`,
        // Deep-link straight to the EDGAR filing index instead of the issuer browse page.
        sourceUrl: `https://www.sec.gov/Archives/edgar/data/${cikPath}/${accessionPath}/${acc}-index.htm`,
      });
      count += 1;
    }
  }

  return results;
}
