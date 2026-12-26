import * as z from 'zod/mini';
import { isAllowedCountry } from '@/shared/allowlist';

const ALLOWED_REGIONS = new Set(['North America', 'Western Europe', 'Asia-Pacific']);
const ALLOWED_VALUE_STYLES = new Set([
  'sector_relative_value',
  'deep_absolute_value',
  'small_cap_value',
  'cap_weighted_value',
  'consensus_global_value',
]);
const ETF_TICKER_RE = /^[A-Za-z0-9.-]{1,10}$/;

function splitNonEmptyCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Request/response query & body schemas for the edge API (single source of truth). */
export const AuthSessionBodySchema = z.object({
  email: z._default(z.email(), 'analyst@valueprism.app'),
  displayName: z._default(z.string().check(z.minLength(1), z.maxLength(60)), 'Value Analyst'),
  tier: z._default(z.enum(['free', 'pro']), 'free'),
});

export const ScreenerParamsSchema = z.object({
  countries: z.optional(
    z.string().check(
      z.maxLength(120),
      z.refine((v) => splitNonEmptyCsv(v).every((code) => isAllowedCountry(code)), 'Invalid developed-market country code'),
    ),
  ),
  sectors: z.optional(z.string().check(z.maxLength(250))),
  regions: z.optional(
    z.string().check(
      z.maxLength(100),
      z.refine((v) => splitNonEmptyCsv(v).every((r) => ALLOWED_REGIONS.has(r)), 'Invalid region group'),
    ),
  ),
  etfs: z.optional(
    z.string().check(
      z.maxLength(80),
      z.refine((v) => splitNonEmptyCsv(v).every((t) => ETF_TICKER_RE.test(t)), 'Invalid ETF ticker'),
    ),
  ),
  styles: z.optional(
    z.string().check(
      z.maxLength(160),
      z.refine((v) => splitNonEmptyCsv(v).every((s) => ALLOWED_VALUE_STYLES.has(s)), 'Invalid value style tag'),
    ),
  ),
  minOverlap: z.optional(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(7))),
  minFScore: z.optional(z.coerce.number().check(z.int(), z.minimum(0), z.maximum(9))),
  maxFwdPe: z.optional(z.coerce.number().check(z.positive())),
  maxPb: z.optional(z.coerce.number().check(z.positive())),
  minFcfYield: z.optional(z.coerce.number()),
  minShareholderYield: z.optional(z.coerce.number()),
  thesisStatus: z.optional(z.enum(['strengthening', 'intact', 'watch_caution', 'value_trap_risk'])),
  currency: z._default(z.enum(['NATIVE', 'USD']), 'NATIVE'),
  sortBy: z._default(
    z.enum([
      'marketCapUsdBillions',
      'fwdPe',
      'pbRatio',
      'evToCfo',
      'fcfYieldPct',
      'shareholderYieldPct',
      'piotroskiFScore',
      'etfOverlapCount',
      'dayChangePct',
    ]),
    'marketCapUsdBillions',
  ),
  sortDir: z._default(z.enum(['asc', 'desc']), 'desc'),
  q: z.optional(z.string().check(z.maxLength(80))),
  // NOTE: z.coerce.boolean() would parse the string "false" as true (Boolean("false") === true),
  // silently filtering anonymous screener results to an empty watchlist. Parse explicitly instead.
  watchlistOnly: z.pipe(
    z.optional(z.string()),
    z.transform((v) => (v === undefined ? undefined : ['true', '1', 'yes'].includes(v.trim().toLowerCase()))),
  ),
  limit: z._default(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(200)), 100),
  offset: z._default(z.coerce.number().check(z.int(), z.minimum(0), z.maximum(10000)), 0),
});

export const SearchParamsSchema = z.object({
  q: z._default(z.string().check(z.maxLength(80)), ''),
  limit: z._default(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(50)), 12),
});

export const BarsParamsSchema = z.object({
  listingId: z.optional(z.string().check(z.maxLength(64))),
  range: z._default(z.enum(['1M', '3M', '6M', '1Y']), '6M'),
  benchmarkEtf: z.optional(z.string().check(z.maxLength(10))),
});

export const PortfolioXRayBodySchema = z.object({
  allocations: z
    .array(
      z.object({
        ticker: z.string().check(z.minLength(1), z.maxLength(10)),
        weightPct: z.number().check(z.minimum(0), z.maximum(100)),
      }),
    )
    .check(z.minLength(1), z.maxLength(7)),
});

export const CompareParamsSchema = z.object({
  figis: z.string().check(z.minLength(1), z.maxLength(160)),
  range: z._default(z.enum(['1M', '3M', '6M', '1Y']), '6M'),
});

export const WireParamsSchema = z.object({
  catalystType: z.optional(
    z.enum([
      'buyback',
      'dividend',
      'activist_stake',
      'earnings_guidance',
      'mna_spinoff',
      'governance_reform',
      'insider_cluster',
      'valuation_rerating',
      'macro_fx',
      'other',
    ]),
  ),
  regime: z.optional(z.enum(['SEC_EDGAR', 'JP_EDINET', 'UK_RNS', 'EU_ESAP'])),
  country: z.optional(
    z.string().check(
      z.maxLength(10),
      z.refine((v) => v.trim().length === 0 || isAllowedCountry(v), 'Invalid developed-market country code'),
    ),
  ),
  sentiment: z.optional(z.enum(['positive', 'negative', 'mixed', 'neutral'])),
  q: z.optional(z.string().check(z.maxLength(80))),
  // Bounds the (already date-ordered) payload as the news/filings tables grow
  // with daily syncs; totals are returned alongside so clients can label the
  // truncation honestly. Applied after filtering, per list.
  limit: z._default(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(1000)), 200),
});


