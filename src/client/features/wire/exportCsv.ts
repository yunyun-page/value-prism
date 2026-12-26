import { escapeCsvCell } from '@/client/features/screener/exportCsv';
import type { RegulatoryFiling } from '@/shared/types';

/** Track B4: exports the currently filtered regulatory filings list as RFC 4180 CSV. */
export function exportFilingsCsv(filings: RegulatoryFiling[]): void {
  const header = [
    'ID', 'Regime', 'Doc_Code', 'Ticker', 'Security_Name', 'Country', 'Filed_At',
    'Catalyst', 'Title', 'AI_Summary', 'Source_URL',
  ];
  const lines = [
    header.map(escapeCsvCell).join(','),
    ...filings.map((f) =>
      [
        f.id,
        f.regime,
        f.docCode,
        f.primaryTicker,
        f.securityName,
        f.countryCode,
        f.filedAt,
        f.catalystTag,
        f.title,
        f.aiSummary,
        f.sourceUrl,
      ]
        .map(escapeCsvCell)
        .join(','),
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'value-prism-filings.csv';
  a.click();
  URL.revokeObjectURL(url);
}
