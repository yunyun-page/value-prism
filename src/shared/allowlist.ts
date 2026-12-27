import type { RegionGroup } from './types';

/**
 * Exact MSCI World 23 Developed Markets ISO 3166-1 alpha-2 allowlist.
 * Any security domiciled outside these 23 countries is rejected at ingestion.
 */
export const ALLOWED_COUNTRY_CODES = [
  'US', 'CA',
  'GB', 'FR', 'DE', 'CH', 'NL', 'SE', 'ES', 'IT', 'DK', 'FI', 'BE', 'AT', 'IE', 'NO', 'PT', 'IL',
  'JP', 'AU', 'SG', 'HK', 'NZ',
] as const;

export type AllowedCountryCode = (typeof ALLOWED_COUNTRY_CODES)[number];

/**
 * Exact ISO 10383 Exchange MIC allowlist (24 developed-market venues).
 */
export const ALLOWED_MICS = [
  'XNYS', 'XNAS', 'ARCX', 'BATS',
  'XLON', 'XETR', 'XPAR', 'XSWX',
  'XTKS', 'XTSE', 'XASX', 'XAMS',
  'XMIL', 'XMAD', 'XSTO', 'XCSE',
  'XBRU', 'XHEL', 'XOSL', 'XWBO',
  'XDUB', 'XSES', 'XHKG', 'XNZE',
] as const;

export type AllowedMic = (typeof ALLOWED_MICS)[number];

const COUNTRY_SET = new Set<string>(ALLOWED_COUNTRY_CODES);
const MIC_SET = new Set<string>(ALLOWED_MICS);

export type RejectionReason =
  | 'NON_ALLOWLIST_COUNTRY'
  | 'NON_ALLOWLIST_MIC'
  | 'NON_EQUITY_ASSET';

export interface EquityAllowlistCandidate {
  symbol?: string;
  countryCode: string;
  mic: string;
  assetClass?: string;
}

export interface AllowlistValidationResult {
  allowed: boolean;
  reasons: RejectionReason[];
}

export interface AllowlistAuditMetrics {
  accepted: number;
  rejected: number;
  byReason: Record<RejectionReason, number>;
}

export function createAllowlistAuditor() {
  const metrics: AllowlistAuditMetrics = {
    accepted: 0,
    rejected: 0,
    byReason: {
      NON_ALLOWLIST_COUNTRY: 0,
      NON_ALLOWLIST_MIC: 0,
      NON_EQUITY_ASSET: 0,
    },
  };

  function validate(candidate: EquityAllowlistCandidate): AllowlistValidationResult {
    const result = validateDevelopedEquity(candidate);
    if (result.allowed) {
      metrics.accepted += 1;
    } else {
      metrics.rejected += 1;
      for (const reason of result.reasons) {
        metrics.byReason[reason] += 1;
      }
    }
    return result;
  }

  function snapshot(): AllowlistAuditMetrics {
    return {
      accepted: metrics.accepted,
      rejected: metrics.rejected,
      byReason: { ...metrics.byReason },
    };
  }

  return { validate, snapshot };
}

export function isAllowedCountry(countryCode: string): countryCode is AllowedCountryCode {
  return COUNTRY_SET.has(countryCode.trim().toUpperCase());
}

export function validateDevelopedEquity(
  candidate: EquityAllowlistCandidate,
): AllowlistValidationResult {
  const reasons: RejectionReason[] = [];
  const country = candidate.countryCode.trim().toUpperCase();
  const mic = candidate.mic.trim().toUpperCase();
  const assetClass = (candidate.assetClass ?? 'EQUITY').trim().toUpperCase();

  if (!COUNTRY_SET.has(country)) {
    reasons.push('NON_ALLOWLIST_COUNTRY');
  }
  if (!MIC_SET.has(mic)) {
    reasons.push('NON_ALLOWLIST_MIC');
  }
  if (assetClass !== 'EQUITY' && assetClass !== 'COMMON_STOCK' && assetClass !== 'ADR') {
    reasons.push('NON_EQUITY_ASSET');
  }

  return {
    allowed: reasons.length === 0,
    reasons,
  };
}

export function getRegionForCountry(countryCode: string): RegionGroup {
  const code = countryCode.trim().toUpperCase();
  if (code === 'US' || code === 'CA') return 'North America';
  if (code === 'JP' || code === 'AU' || code === 'SG' || code === 'HK' || code === 'NZ') {
    return 'Asia-Pacific';
  }
  return 'Western Europe';
}

/**
 * Official issuer CSV country name -> ISO 3166-1 alpha-2 map for all 23 MSCI World Developed Markets.
 */
export const COUNTRY_NAME_TO_ISO: Record<string, AllowedCountryCode> = {
  'united states': 'US',
  usa: 'US',
  us: 'US',
  canada: 'CA',
  ca: 'CA',
  'united kingdom': 'GB',
  uk: 'GB',
  gb: 'GB',
  france: 'FR',
  fr: 'FR',
  germany: 'DE',
  de: 'DE',
  switzerland: 'CH',
  ch: 'CH',
  netherlands: 'NL',
  nl: 'NL',
  sweden: 'SE',
  se: 'SE',
  spain: 'ES',
  es: 'ES',
  italy: 'IT',
  it: 'IT',
  denmark: 'DK',
  dk: 'DK',
  finland: 'FI',
  fi: 'FI',
  belgium: 'BE',
  be: 'BE',
  austria: 'AT',
  at: 'AT',
  ireland: 'IE',
  ie: 'IE',
  norway: 'NO',
  no: 'NO',
  portugal: 'PT',
  pt: 'PT',
  israel: 'IL',
  il: 'IL',
  japan: 'JP',
  jp: 'JP',
  australia: 'AU',
  au: 'AU',
  singapore: 'SG',
  sg: 'SG',
  'hong kong': 'HK',
  hk: 'HK',
  'new zealand': 'NZ',
  nz: 'NZ',
};

/**
 * Official issuer CSV exchange name -> ISO 10383 MIC map for all 24 allowlisted venues.
 */
export const EXCHANGE_NAME_TO_MIC: Record<string, AllowedMic> = {
  xnys: 'XNYS',
  'new york stock exchange': 'XNYS',
  'new york stock exchange inc.': 'XNYS',
  nyse: 'XNYS',
  xnas: 'XNAS',
  nasdaq: 'XNAS',
  'nasdaq stock market': 'XNAS',
  arcx: 'ARCX',
  'nyse arca': 'ARCX',
  bats: 'BATS',
  'cboe bzx': 'BATS',
  xlon: 'XLON',
  'london stock exchange': 'XLON',
  xetr: 'XETR',
  xetra: 'XETR',
  'deutsche boerse xetra': 'XETR',
  xpar: 'XPAR',
  'euronext paris': 'XPAR',
  'nyse euronext - euronext paris': 'XPAR',
  xswx: 'XSWX',
  'six swiss exchange': 'XSWX',
  xtks: 'XTKS',
  'tokyo stock exchange': 'XTKS',
  xtse: 'XTSE',
  'toronto stock exchange': 'XTSE',
  xasx: 'XASX',
  'asx - all markets': 'XASX',
  'australian securities exchange': 'XASX',
  xams: 'XAMS',
  'euronext amsterdam': 'XAMS',
  'nyse euronext - euronext amsterdam': 'XAMS',
  xmil: 'XMIL',
  'borsa italiana': 'XMIL',
  xmad: 'XMAD',
  'bolsa de madrid': 'XMAD',
  xsto: 'XSTO',
  'nasdaq omx nordic': 'XSTO',
  'nasdaq stockholm': 'XSTO',
  xcse: 'XCSE',
  'omx nordic exchange copenhagen a/s': 'XCSE',
  'nasdaq copenhagen': 'XCSE',
  xbru: 'XBRU',
  'euronext brussels': 'XBRU',
  'nyse euronext - euronext brussels': 'XBRU',
  xhel: 'XHEL',
  'nasdaq omx helsinki ltd.': 'XHEL',
  'nasdaq helsinki': 'XHEL',
  xosl: 'XOSL',
  'oslo bors asa': 'XOSL',
  'oslo bors': 'XOSL',
  xwbo: 'XWBO',
  'wiener boerse ag': 'XWBO',
  xdub: 'XDUB',
  'irish stock exchange - all market': 'XDUB',
  'euronext dublin': 'XDUB',
  xses: 'XSES',
  'singapore exchange': 'XSES',
  xhkg: 'XHKG',
  'hong kong exchanges and clearing ltd': 'XHKG',
  'hong kong stock exchange': 'XHKG',
  xnze: 'XNZE',
  'new zealand exchange ltd': 'XNZE',
  nzx: 'XNZE',
};

export function resolveCountryCodeFromName(raw: string): string {
  const key = raw.trim().toLowerCase();
  return COUNTRY_NAME_TO_ISO[key] ?? raw.trim().toUpperCase();
}

export function resolveMicFromExchangeName(raw: string): string {
  const key = raw.trim().toLowerCase();
  return EXCHANGE_NAME_TO_MIC[key] ?? raw.trim().toUpperCase();
}
