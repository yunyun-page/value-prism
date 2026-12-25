import type { ScreenerRow } from '@/worker/db/repository';

const FORMULA_TRIGGER_RE = /^\s*[=+\-@\t\r]/;
const CSV_SPECIAL_CHAR_RE = /[",\r\n]/;

/**
 * Escapes a single CSV cell per RFC 4180 and neutralizes leading spreadsheet
 * formula triggers (=, +, -, @, \t, \r, including after leading whitespace)
 * on non-numeric cells while keeping finite numeric values (including negative
 * metrics) as plain unquoted numbers.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  const raw = String(value);
  const neutralized = FORMULA_TRIGGER_RE.test(raw);
  const safe = neutralized ? `'${raw}` : raw;
  if (neutralized || CSV_SPECIAL_CHAR_RE.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportScreenerCsv(rows: ScreenerRow[], currency: string): void {
  const header = [
    'Ticker', 'Name', 'FIGI', 'Country', 'MIC', 'Sector', 'Price', 'Currency',
    'Fwd_PE', 'PB', 'EV_CFO', 'FCF_Yield_Pct', 'Shareholder_Yield_Pct', 'Piotroski_FScore', 'ETF_Overlap', 'Thesis_Status',
  ];
  const lines = [
    header.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      [
        r.primaryListing.localTicker,
        r.name,
        r.shareClassFigi,
        r.countryCode,
        r.primaryListing.mic,
        r.gicsSector,
        r.displayPrice,
        r.displayCurrency,
        r.fwdPe,
        r.pbRatio,
        r.evToCfo,
        r.fcfYieldPct,
        r.shareholderYieldPct,
        r.piotroskiFScore,
        r.etfOverlapCount,
        r.thesisStatus,
      ]
        .map(escapeCsvCell)
        .join(','),
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `value-prism-screener-${currency.toLowerCase()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
