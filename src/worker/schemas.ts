import * as z from 'zod/mini';

/** Request/response query & body schemas for the edge API (single source of truth). */
export const AuthSessionBodySchema = z.object({
  email: z._default(z.email(), 'analyst@valueprism.app'),
  displayName: z._default(z.string().check(z.minLength(1), z.maxLength(60)), 'Value Analyst'),
  tier: z._default(z.enum(['free', 'pro']), 'free'),
});

export const ScreenerParamsSchema = z.object({
  countries: z.optional(z.string()),
  sectors: z.optional(z.string()),
  regions: z.optional(z.string()),
  etfs: z.optional(z.string()),
  styles: z.optional(z.string()),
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
  offset: z._default(z.coerce.number().check(z.int(), z.minimum(0)), 0),
});

export const SearchParamsSchema = z.object({
  q: z._default(z.string().check(z.maxLength(80)), ''),
  limit: z._default(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(50)), 12),
});

export const BarsParamsSchema = z.object({
  listingId: z.optional(z.string()),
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
  figis: z.string().check(z.minLength(1)),
  range: z._default(z.enum(['1M', '3M', '6M', '1Y']), '6M'),
});

export const WireParamsSchema = z.object({
  catalystType: z.optional(z.string()),
  regime: z.optional(z.enum(['SEC_EDGAR', 'JP_EDINET', 'UK_RNS', 'EU_ESAP'])),
  country: z.optional(z.string()),
  sentiment: z.optional(z.enum(['positive', 'negative', 'mixed', 'neutral'])),
  q: z.optional(z.string().check(z.maxLength(80))),
  // Bounds the (already date-ordered) payload as the news/filings tables grow
  // with daily syncs; totals are returned alongside so clients can label the
  // truncation honestly. Applied after filtering, per list.
  limit: z._default(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(1000)), 200),
});


