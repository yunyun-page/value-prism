/**
 * Track B2: CSV holdings import parser for the Portfolio Tracker.
 * Accepts `ticker,shares[,cost_basis]` rows with an optional header
 * (ticker|symbol, shares|quantity|qty, cost_basis|cost|avg_cost).
 */
export interface ParsedPortfolioRow {
  ticker: string;
  shares: number;
  costBasis?: number;
}

export interface PortfolioCsvParseResult {
  rows: ParsedPortfolioRow[];
  errors: string[];
}

export const MAX_PORTFOLIO_ROWS = 200;

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

export function parsePortfolioCsv(csv: string): PortfolioCsvParseResult {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    return { rows: [], errors: ['CSV is empty'] };
  }

  const firstCells = splitCsvLine(lines[0]).map((cell) => cell.toLowerCase());
  let header = firstCells;
  let startIndex = 1;
  if (!firstCells.includes('ticker') && !firstCells.includes('symbol')) {
    // Headerless CSV: default column order ticker,shares,cost_basis.
    header = ['ticker', 'shares', 'cost_basis'];
    startIndex = 0;
  }

  const tickerIdx = header.findIndex((cell) => cell === 'ticker' || cell === 'symbol');
  const sharesIdx = header.findIndex((cell) => cell === 'shares' || cell === 'quantity' || cell === 'qty');
  const costIdx = header.findIndex((cell) => cell === 'cost_basis' || cell === 'cost' || cell === 'avg_cost');
  if (tickerIdx < 0 || sharesIdx < 0) {
    return { rows: [], errors: ['CSV header must include ticker and shares columns'] };
  }

  const rows: ParsedPortfolioRow[] = [];
  const errors: string[] = [];
  for (let i = startIndex; i < lines.length; i += 1) {
    if (rows.length >= MAX_PORTFOLIO_ROWS) {
      errors.push(`Too many rows (max ${MAX_PORTFOLIO_ROWS})`);
      break;
    }
    const cells = splitCsvLine(lines[i]);
    const ticker = (cells[tickerIdx] ?? '').toUpperCase();
    const sharesRaw = cells[sharesIdx] ?? '';
    const shares = Number(sharesRaw);
    const costRaw = costIdx >= 0 ? (cells[costIdx] ?? '') : '';
    const costBasis = costRaw === '' ? undefined : Number(costRaw);

    if (!/^[A-Z0-9.-]{1,12}$/.test(ticker)) {
      errors.push(`Row ${i + 1}: invalid ticker "${ticker}"`);
      continue;
    }
    if (sharesRaw === '' || !Number.isFinite(shares) || shares <= 0) {
      errors.push(`Row ${i + 1}: invalid shares "${sharesRaw}"`);
      continue;
    }
    if (costBasis !== undefined && (!Number.isFinite(costBasis) || costBasis < 0)) {
      errors.push(`Row ${i + 1}: invalid cost basis "${costRaw}"`);
      continue;
    }
    rows.push({ ticker, shares, ...(costBasis !== undefined ? { costBasis } : {}) });
  }
  return { rows, errors };
}
