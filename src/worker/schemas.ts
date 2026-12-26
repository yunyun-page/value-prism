import * as z from 'zod/mini';
import { isAllowedCountry } from '@/shared/allowlist';
import { REGION_GROUPS, VALUE_STYLE_TAGS } from '@/shared/types';

export const SCREENER_FILTER_LIMITS = {
  countries: { maxLength: 160, maxItems: 25 },
  sectors: { maxLength: 400, maxItems: 15 },
  regions: { maxLength: 120, maxItems: 5 },
  etfs: { maxLength: 120, maxItems: 10 },
  styles: { maxLength: 200, maxItems: 10 },
} as const;

export const MAX_SCREENER_FILTER_TOKENS = 50;

const REGION_GROUP_SET: ReadonlySet<string> = new Set(REGION_GROUPS);
const VALUE_STYLE_TAG_SET: ReadonlySet<string> = new Set(VALUE_STYLE_TAGS);
const ETF_TICKER_RE = /^[A-Za-z0-9.-]{1,10}$/;

export function parseCsvFilterTokens(raw: string): string[] {
  return raw
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

function boundedCsvFilterSchema(opts: {
  name: string;
  maxLength: number;
  maxItems: number;
  allowlist?: ReadonlySet<string>;
  validateToken?: (token: string) => boolean;
}) {
  return z.optional(
    z.string().check(
      z.maxLength(opts.maxLength),
      z.refine(
        (raw) => {
          const tokens = parseCsvFilterTokens(raw);
          if (tokens.length > opts.maxItems) return false;
          if (opts.allowlist && tokens.some((token) => !opts.allowlist!.has(token))) {
            return false;
          }
          if (opts.validateToken && tokens.some((token) => !opts.validateToken!(token))) {
            return false;
          }
          return true;
        },
        {
          message:
            opts.allowlist || opts.validateToken
              ? `${opts.name} must contain at most ${opts.maxItems} allowlisted values`
              : `${opts.name} must contain at most ${opts.maxItems} values`,
        },
      ),
    ),
  );
}

/** Request/response query & body schemas for the edge API (single source of truth). */
export const AuthSessionBodySchema = z.object({
  email: z._default(z.email(), 'analyst@valueprism.app'),
  displayName: z._default(z.string().check(z.minLength(1), z.maxLength(60)), 'Value Analyst'),
  tier: z._default(z.enum(['free', 'pro']), 'free'),
});

export const ScreenerParamsSchema = z
  .object({
    countries: boundedCsvFilterSchema({
      name: 'countries',
      ...SCREENER_FILTER_LIMITS.countries,
      validateToken: (code) => isAllowedCountry(code),
    }),
    sectors: boundedCsvFilterSchema({
      name: 'sectors',
      ...SCREENER_FILTER_LIMITS.sectors,
    }),
    regions: boundedCsvFilterSchema({
      name: 'regions',
      ...SCREENER_FILTER_LIMITS.regions,
      allowlist: REGION_GROUP_SET,
    }),
    etfs: boundedCsvFilterSchema({
      name: 'etfs',
      ...SCREENER_FILTER_LIMITS.etfs,
      validateToken: (ticker) => ETF_TICKER_RE.test(ticker),
    }),
    styles: boundedCsvFilterSchema({
      name: 'styles',
      ...SCREENER_FILTER_LIMITS.styles,
      allowlist: VALUE_STYLE_TAG_SET,
    }),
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
  })
  .check(
    z.refine(
      (data) => {
        const totalTokens =
          (data.countries ? parseCsvFilterTokens(data.countries).length : 0) +
          (data.sectors ? parseCsvFilterTokens(data.sectors).length : 0) +
          (data.regions ? parseCsvFilterTokens(data.regions).length : 0) +
          (data.etfs ? parseCsvFilterTokens(data.etfs).length : 0) +
          (data.styles ? parseCsvFilterTokens(data.styles).length : 0);
        return totalTokens <= MAX_SCREENER_FILTER_TOKENS;
      },
      {
        message: `Combined screener filter list values must not exceed ${MAX_SCREENER_FILTER_TOKENS} items`,
      },
    ),
  );

export const SearchParamsSchema = z.object({
  q: z._default(z.string().check(z.maxLength(80)), ''),
  limit: z._default(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(50)), 12),
});

export const BarsParamsSchema = z.object({
  listingId: z.optional(z.string().check(z.maxLength(64))),
  range: z._default(z.enum(['1M', '3M', '6M', '1Y']), '6M'),
  benchmarkEtf: z.optional(z.string().check(z.maxLength(10))),
  // Older-history cursor (UTC seconds) for incremental chart prepend (Track C3).
  before: z.optional(z.coerce.number().check(z.int(), z.minimum(1))),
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

/** Track B6: persisted screener screens payload validation (max 20 screens/user). */
const SavedScreenFiltersSchema = z.object({
  countries: z.array(z.string().check(z.maxLength(2))).check(z.maxLength(30)),
  regions: z.array(z.enum(REGION_GROUPS)).check(z.maxLength(10)),
  sectors: z.array(z.string().check(z.maxLength(80))).check(z.maxLength(20)),
  etfs: z.array(z.string().check(z.maxLength(8))).check(z.maxLength(10)),
  styles: z.array(z.enum(VALUE_STYLE_TAGS)).check(z.maxLength(10)),
  minFScore: z.number().check(z.minimum(0), z.maximum(9)),
  minOverlap: z.number().check(z.minimum(0), z.maximum(7)),
  maxFwdPe: z.string().check(z.maxLength(20)),
  maxPb: z.string().check(z.maxLength(20)),
  minFcfYield: z.string().check(z.maxLength(20)),
  minShareholderYield: z.string().check(z.maxLength(20)),
  thesisStatus: z.string().check(z.maxLength(30)),
  currency: z.enum(['NATIVE', 'USD']),
  sortBy: z.string().check(z.maxLength(40)),
  sortDir: z.enum(['asc', 'desc']),
  q: z.string().check(z.maxLength(80)),
});

export const SavedScreenSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(64)),
  name: z
    .string()
    .check(
      z.minLength(1),
      z.maxLength(60),
      z.refine((value) => value.trim().length > 0, { message: 'Screen name must not be blank' }),
    ),
  slug: z.string().check(z.maxLength(600)),
  filters: SavedScreenFiltersSchema,
  createdAt: z.string().check(z.maxLength(40)),
});

export const PortfolioImportBodySchema = z.object({
  csv: z.optional(z.string().check(z.maxLength(20000))),
  positions: z.optional(
    z
      .array(
        z.object({
          ticker: z.string().check(z.minLength(1), z.maxLength(12)),
          shares: z.number().check(z.positive()),
          costBasis: z.optional(z.number().check(z.minimum(0))),
        }),
      )
      .check(z.maxLength(200)),
  ),
});

export const SavedScreensBodySchema = z.object({
  screens: z.array(SavedScreenSchema).check(z.maxLength(20)),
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


