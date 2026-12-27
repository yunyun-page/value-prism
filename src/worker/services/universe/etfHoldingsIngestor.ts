import {
  createAllowlistAuditor,
  resolveCountryCodeFromName,
  resolveMicFromExchangeName,
  type AllowlistAuditMetrics,
} from '@/shared/allowlist';
import type { ValueStyleTag } from '@/shared/types';

export interface RawEtfHoldingRow {
  ticker: string;
  name: string;
  isin: string;
  countryCode: string;
  mic: string;
  assetClass: string;
  gicsSector?: string;
  currency?: string;
  price?: number;
  weightPct: number;
  marketValueUsd: number;
  sharesHeld: number;
}

export interface IngestedEtfHolding extends RawEtfHoldingRow {
  etfTicker: string;
}

export interface RebalancingDiffRecord {
  etfTicker: string;
  isin: string;
  ticker: string;
  name: string;
  changeType: 'ADDED' | 'REMOVED' | 'WEIGHT_INCREASE' | 'WEIGHT_DECREASE';
  previousWeightPct: number;
  newWeightPct: number;
  weightDeltaPct: number;
}

/**
 * Official public Rule 6c-11 / UCITS holdings CSV endpoints for iShares anchor ETFs.
 */
export const ISHARES_PUBLIC_CSV_SOURCES: Record<string, string> = {
  IWVL: 'https://www.ishares.com/uk/individual/en/products/270048/ishares-msci-world-value-factor-ucits-etf/1506575576011.ajax?fileType=csv&fileName=IWVL_holdings&dataType=fund',
  EFV: 'https://www.ishares.com/us/products/239639/ishares-msci-eafe-value-etf/1467271812596.ajax?fileType=csv&fileName=EFV_holdings&dataType=fund',
  VLUE: 'https://www.ishares.com/us/products/251616/ishares-msci-usa-value-factor-etf/1467271812596.ajax?fileType=csv&fileName=VLUE_holdings&dataType=fund',
};

export interface AnchorEtfSourceSpec {
  ticker: string;
  issuer: string;
  disclosureRegime: 'UCITS_PUBLIC_CSV' | 'SEC_RULE_6C11_CSV';
  csvUrl?: string;
  fallbackSupported: boolean;
}

/**
 * Registry covering all 7 Anchor Developed-Market Value ETFs (IWVL, XDEV, EFV, VLUE, VTV, DFIV, AVDV).
 */
export const ANCHOR_ETF_CSV_SOURCES: Record<string, AnchorEtfSourceSpec> = {
  IWVL: { ticker: 'IWVL', issuer: 'BlackRock iShares', disclosureRegime: 'UCITS_PUBLIC_CSV', csvUrl: ISHARES_PUBLIC_CSV_SOURCES.IWVL, fallbackSupported: true },
  XDEV: { ticker: 'XDEV', issuer: 'DWS Xtrackers', disclosureRegime: 'UCITS_PUBLIC_CSV', csvUrl: 'https://etf.dws.com/en-gb/IE00BL25JM42-msci-world-value-ucits-etf-1c/', fallbackSupported: true },
  EFV: { ticker: 'EFV', issuer: 'BlackRock iShares', disclosureRegime: 'SEC_RULE_6C11_CSV', csvUrl: ISHARES_PUBLIC_CSV_SOURCES.EFV, fallbackSupported: true },
  VLUE: { ticker: 'VLUE', issuer: 'BlackRock iShares', disclosureRegime: 'SEC_RULE_6C11_CSV', csvUrl: ISHARES_PUBLIC_CSV_SOURCES.VLUE, fallbackSupported: true },
  VTV: { ticker: 'VTV', issuer: 'Vanguard', disclosureRegime: 'SEC_RULE_6C11_CSV', csvUrl: 'https://investor.vanguard.com/investment-products/etfs/profile/vtv', fallbackSupported: true },
  DFIV: { ticker: 'DFIV', issuer: 'Dimensional', disclosureRegime: 'SEC_RULE_6C11_CSV', csvUrl: 'https://www.dimensional.com/us-en/funds/dfiv/international-value-etf', fallbackSupported: true },
  AVDV: { ticker: 'AVDV', issuer: 'Avantis Investors', disclosureRegime: 'SEC_RULE_6C11_CSV', csvUrl: 'https://www.avantisinvestors.com/avantis-investments/avantis-international-small-cap-value-etf/', fallbackSupported: true },
};

/**
 * RFC-4180 quote-safe CSV line parser (handles quoted fields containing commas like "1,234,567.89").
 */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseNumericCell(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[$,%\s,]/g, '');
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Dual-format ETF holdings CSV parser supporting:
 * 1) Normalized Value Prism CSV (ticker,name,isin,country_code,mic,asset_class,weight_pct,...)
 * 2) Official iShares Rule 6c-11 / UCITS CSV (with metadata preamble lines, Location, Exchange, Weight (%), Asset Class)
 * Strictly enforces the 23-country + 24-MIC developed-market equity allowlist.
 */
export function parseAndFilterEtfHoldingsCsv(
  etfTicker: string,
  csvContent: string,
): { holdings: IngestedEtfHolding[]; audit: AllowlistAuditMetrics } {
  const rawLines = csvContent
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length < 2) {
    return { holdings: [], audit: createAllowlistAuditor().snapshot() };
  }

  // Auto-skip iShares metadata preamble until we find the actual header row
  let headerIdx = 0;
  for (let i = 0; i < Math.min(rawLines.length, 25); i += 1) {
    const cols = parseCsvLine(rawLines[i]).map((h) => h.toLowerCase());
    if (cols.includes('ticker') && cols.includes('name')) {
      headerIdx = i;
      break;
    }
  }

  const headers = parseCsvLine(rawLines[headerIdx]).map((h) => h.toLowerCase());
  const findCol = (...candidates: string[]) => {
    for (const c of candidates) {
      const i = headers.indexOf(c);
      if (i !== -1) return i;
    }
    return -1;
  };

  const tickerCol = findCol('ticker', 'issuer ticker');
  const nameCol = findCol('name');
  const isinCol = findCol('isin');
  const countryCol = findCol('country_code', 'location', 'country');
  const micCol = findCol('mic', 'exchange');
  const assetClassCol = findCol('asset_class', 'asset class');
  const sectorCol = findCol('gics_sector', 'sector');
  const currencyCol = findCol('currency', 'market currency');
  const priceCol = findCol('price');
  const weightCol = findCol('weight_pct', 'weight (%)', 'weight');
  const mvCol = findCol('market_value_usd', 'market value');
  const sharesCol = findCol('shares_held', 'quantity', 'shares');

  const auditor = createAllowlistAuditor();
  const holdings: IngestedEtfHolding[] = [];

  for (let i = headerIdx + 1; i < rawLines.length; i += 1) {
    const cols = parseCsvLine(rawLines[i]);
    if (cols.length < 3) continue;

    const ticker = (tickerCol >= 0 ? cols[tickerCol] : '') ?? '';
    const name = (nameCol >= 0 ? cols[nameCol] : '') ?? ticker;
    if (!ticker || ticker === '-' || name.toLowerCase().startsWith('the content contained')) {
      continue;
    }

    const rawCountry = (countryCol >= 0 ? cols[countryCol] : '') ?? '';
    const rawMic = (micCol >= 0 ? cols[micCol] : '') ?? '';
    const rawAssetClass = (assetClassCol >= 0 ? cols[assetClassCol] : 'EQUITY') ?? 'EQUITY';

    const countryCode = resolveCountryCodeFromName(rawCountry);
    const mic = resolveMicFromExchangeName(rawMic);
    const assetClass = rawAssetClass.trim().toUpperCase();

    const check = auditor.validate({ symbol: ticker, countryCode, mic, assetClass });
    if (!check.allowed) continue;

    const isin = ((isinCol >= 0 ? cols[isinCol] : '') || `SYN-${countryCode}-${mic}-${ticker}`).toUpperCase();

    holdings.push({
      etfTicker: etfTicker.toUpperCase(),
      ticker,
      name,
      isin,
      countryCode,
      mic,
      assetClass,
      gicsSector: sectorCol >= 0 ? cols[sectorCol] || undefined : undefined,
      currency: currencyCol >= 0 ? cols[currencyCol] || undefined : undefined,
      price: priceCol >= 0 ? parseNumericCell(cols[priceCol]) || undefined : undefined,
      weightPct: parseNumericCell(weightCol >= 0 ? cols[weightCol] : undefined),
      marketValueUsd: parseNumericCell(mvCol >= 0 ? cols[mvCol] : undefined),
      sharesHeld: Math.round(parseNumericCell(sharesCol >= 0 ? cols[sharesCol] : undefined)),
    });
  }

  return { holdings, audit: auditor.snapshot() };
}

export async function fetchEtfHoldingsCsv(
  url: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 15_000,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: {
        'User-Agent': 'ValuePrism/1.0 (+https://valueprism.app)',
        Accept: 'text/csv,text/plain,*/*',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`ETF holdings CSV HTTP ${res.status}`);
    }
    const text = await res.text();
    const head = text.trimStart().slice(0, 64).toLowerCase();
    if (head.startsWith('<!doctype html') || head.startsWith('<html')) {
      throw new Error('ETF holdings endpoint returned HTML interstitial/WAF page instead of CSV');
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Detects additions, deletions, and material weight changes (> 50 bps = 0.50%)
 * between consecutive ETF holding snapshots (especially May/Nov MSCI reviews).
 */
export function detectRebalancingDiffs(
  etfTicker: string,
  previous: IngestedEtfHolding[],
  current: IngestedEtfHolding[],
  thresholdPct = 0.5,
): RebalancingDiffRecord[] {
  const prevMap = new Map(previous.map((h) => [h.isin, h]));
  const currMap = new Map(current.map((h) => [h.isin, h]));
  const diffs: RebalancingDiffRecord[] = [];

  for (const [isin, curr] of currMap) {
    const prev = prevMap.get(isin);
    if (!prev) {
      diffs.push({
        etfTicker,
        isin,
        ticker: curr.ticker,
        name: curr.name,
        changeType: 'ADDED',
        previousWeightPct: 0,
        newWeightPct: curr.weightPct,
        weightDeltaPct: Number(curr.weightPct.toFixed(2)),
      });
    } else {
      const delta = Number((curr.weightPct - prev.weightPct).toFixed(2));
      if (Math.abs(delta) >= thresholdPct) {
        diffs.push({
          etfTicker,
          isin,
          ticker: curr.ticker,
          name: curr.name,
          changeType: delta > 0 ? 'WEIGHT_INCREASE' : 'WEIGHT_DECREASE',
          previousWeightPct: prev.weightPct,
          newWeightPct: curr.weightPct,
          weightDeltaPct: delta,
        });
      }
    }
  }

  for (const [isin, prev] of prevMap) {
    if (!currMap.has(isin)) {
      diffs.push({
        etfTicker,
        isin,
        ticker: prev.ticker,
        name: prev.name,
        changeType: 'REMOVED',
        previousWeightPct: prev.weightPct,
        newWeightPct: 0,
        weightDeltaPct: Number((-prev.weightPct).toFixed(2)),
      });
    }
  }

  return diffs;
}

export function classifyValueStyleTags(etfTickers: string[]): ValueStyleTag[] {
  const upper = new Set(etfTickers.map((t) => t.toUpperCase()));
  const tags: ValueStyleTag[] = [];
  if (upper.has('IWVL') || upper.has('XDEV') || upper.has('VLUE')) tags.push('sector_relative_value');
  if (upper.has('DFIV') || upper.has('EFV')) tags.push('deep_absolute_value');
  if (upper.has('AVDV')) tags.push('small_cap_value');
  if (upper.has('VTV')) tags.push('cap_weighted_value');
  if (upper.size >= 3) tags.push('consensus_global_value');
  return tags;
}
