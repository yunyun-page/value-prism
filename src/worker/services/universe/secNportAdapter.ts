import { isAllowedCountry } from '@/shared/allowlist';
import type { CacheStore } from '@/worker/lib/cache';
import { SecRateLimiter } from '@/worker/services/filings/secEdgarAdapter';

export interface SecNportEtfSpec {
  ticker: string;
  cik: string;
  seriesId: string;
}

/**
 * Official SEC EDGAR CIK + Series IDs for the 5 US-listed Anchor Value ETFs
 * (verified from https://www.sec.gov/files/company_tickers_mf.json).
 */
export const US_ANCHOR_ETF_NPORT_SPECS: readonly SecNportEtfSpec[] = [
  { ticker: 'VLUE', cik: '0001100663', seriesId: 'S000040205' },
  { ticker: 'EFV', cik: '0001100663', seriesId: 'S000004438' },
  { ticker: 'VTV', cik: '0000036405', seriesId: 'S000002840' },
  { ticker: 'DFIV', cik: '0001816125', seriesId: 'S000070904' },
  { ticker: 'AVDV', cik: '0001710607', seriesId: 'S000066457' },
];

export interface ParsedNportHolding {
  etfTicker: string;
  name: string;
  isin?: string;
  cusip?: string;
  countryCode: string;
  currency: string;
  weightPct: number;
  marketValueUsd: number;
  sharesHeld: number;
}

export interface ParsedNportSnapshot {
  etfTicker: string;
  repPdDate: string;
  fileDate: string;
  accessionNumber: string;
  holdings: ParsedNportHolding[];
  allowlistRejected: number;
}

const EQUITY_ASSET_CATS = new Set(['EC', 'EP']);

const CORP_SUFFIX_PATTERN =
  /\b(incorporated|inc|corporation|corp|company|co|public limited company|plc|limited|ltd|nv|ag|sa|se|ab|asa|oyj|spa|kk|holdings|holding|group|the)\b/g;

/**
 * Normalizes issuer names for fallback matching when an N-PORT entry omits ISIN
 * or uses an ADR/local variant (e.g. "TOYOTA MOTOR CORP" <-> "Toyota Motor Corporation").
 */
export function normalizeNportIssuerName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(CORP_SUFFIX_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i'));
  return m ? m[1].trim() : '';
}

function decodeBasicXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Lightweight regex-based parser for SEC Form N-PORT primary_doc.xml (Cloudflare Workers compatible).
 * Strictly enforces the 23 MSCI World Developed Markets country allowlist and equity asset categories.
 */
export function parseSecNportXml(
  etfTicker: string,
  xmlContent: string,
  meta: { fileDate?: string; accessionNumber?: string } = {},
): ParsedNportSnapshot {
  const repPdDate = extractTag(xmlContent, 'repPdDate') || meta.fileDate || new Date().toISOString().slice(0, 10);
  const holdings: ParsedNportHolding[] = [];
  let allowlistRejected = 0;

  const blockRegex = /<invstOrSec>([\s\S]*?)<\/invstOrSec>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(xmlContent)) !== null) {
    const block = match[1];
    const assetCat = extractTag(block, 'assetCat').toUpperCase();
    if (!EQUITY_ASSET_CATS.has(assetCat)) continue;

    const countryCode = extractTag(block, 'invCountry').toUpperCase();
    if (!countryCode || !isAllowedCountry(countryCode)) {
      allowlistRejected += 1;
      continue;
    }

    const weightPct = Number.parseFloat(extractTag(block, 'pctVal'));
    if (!Number.isFinite(weightPct) || weightPct <= 0) continue;

    const marketValueUsd = Number.parseFloat(extractTag(block, 'valUSD')) || 0;
    const sharesHeld = Math.round(Number.parseFloat(extractTag(block, 'balance')) || 0);
    const currency = extractTag(block, 'curCd').toUpperCase() || 'USD';
    const rawName = decodeBasicXmlEntities(extractTag(block, 'name') || extractTag(block, 'title'));
    if (!rawName) continue;

    const isinMatch = block.match(/<isin\s+value="([^"]+)"/i);
    const isin = isinMatch ? isinMatch[1].trim().toUpperCase() : undefined;
    const rawCusip = extractTag(block, 'cusip').toUpperCase();
    const cusip = rawCusip && rawCusip !== '000000000' && rawCusip !== 'N/A' ? rawCusip : undefined;

    holdings.push({
      etfTicker: etfTicker.toUpperCase(),
      name: rawName,
      isin: isin && isin !== 'N/A' ? isin : undefined,
      cusip,
      countryCode,
      currency,
      weightPct: Number(weightPct.toFixed(4)),
      marketValueUsd,
      sharesHeld,
    });
  }

  return {
    etfTicker: etfTicker.toUpperCase(),
    repPdDate,
    fileDate: meta.fileDate ?? repPdDate,
    accessionNumber: meta.accessionNumber ?? '',
    holdings,
    allowlistRejected,
  };
}

async function fetchWithTimeout(
  url: string,
  userAgent: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json,application/xml,text/xml,*/*',
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches the latest SEC EDGAR Form N-PORT-P XML for a US-listed Anchor ETF series,
 * respecting SEC's <= 8 req/sec rate limit, declared User-Agent, 15s timeout, and 24h KV cache.
 */
export async function fetchLatestSecNportHoldings(
  spec: SecNportEtfSpec,
  userAgent: string,
  options: {
    limiter?: SecRateLimiter;
    fetchImpl?: typeof fetch;
    cache?: CacheStore;
    timeoutMs?: number;
  } = {},
): Promise<ParsedNportSnapshot | null> {
  if (!userAgent || !userAgent.includes('@')) {
    throw new Error('SEC EDGAR requires a declared User-Agent header with contact email');
  }

  const cacheKey = `nport:v1:${spec.ticker.toUpperCase()}`;
  if (options.cache) {
    const cached = await options.cache.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached) as ParsedNportSnapshot;
      } catch {
        // ignore corrupt cache entry
      }
    }
  }

  const fetchImpl: typeof fetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const limiter = options.limiter ?? new SecRateLimiter(8);
  const timeoutMs = options.timeoutMs ?? 15_000;

  await limiter.acquire();

  const startDate = new Date(Date.now() - 270 * 86_400_000).toISOString().slice(0, 10);
  const searchUrl = `https://efts.sec.gov/LATEST/search-index?q=${encodeURIComponent(`"${spec.seriesId}"`)}&forms=NPORT-P&dateRange=custom&startdt=${startDate}`;
  const searchRes = await fetchWithTimeout(searchUrl, userAgent, fetchImpl, timeoutMs);
  if (!searchRes.ok) {
    throw new Error(`SEC EFTS HTTP ${searchRes.status}`);
  }

  const searchPayload = (await searchRes.json()) as {
    hits?: {
      hits?: Array<{
        _id?: string;
        _source?: { adsh?: string; file_date?: string; ciks?: string[] };
      }>;
    };
  };

  const hits = (searchPayload.hits?.hits ?? [])
    .filter((h) => h._source?.adsh && h._source?.file_date)
    .sort((a, b) => (b._source!.file_date ?? '').localeCompare(a._source!.file_date ?? ''));

  const latest = hits[0];
  if (!latest || !latest._source?.adsh) {
    return null;
  }

  const adsh = latest._source.adsh;
  const fileDate = latest._source.file_date ?? '';
  const cikNum = Number.parseInt(latest._source.ciks?.[0] ?? spec.cik, 10);
  const filename = latest._id?.includes(':') ? latest._id.split(':')[1] : 'primary_doc.xml';
  const adshNoDash = adsh.replace(/-/g, '');
  const xmlUrl = `https://www.sec.gov/Archives/edgar/data/${cikNum}/${adshNoDash}/${filename}`;

  await limiter.acquire();

  const xmlRes = await fetchWithTimeout(xmlUrl, userAgent, fetchImpl, timeoutMs);
  if (!xmlRes.ok) {
    throw new Error(`SEC N-PORT XML HTTP ${xmlRes.status}`);
  }

  const xmlText = await xmlRes.text();
  const parsed = parseSecNportXml(spec.ticker, xmlText, { fileDate, accessionNumber: adsh });

  if (options.cache && parsed.holdings.length > 0) {
    await options.cache.put(cacheKey, JSON.stringify(parsed), 86_400);
  }

  return parsed;
}
