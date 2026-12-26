import { afterEach, describe, expect, it, vi } from 'vitest';
import { escapeCsvCell, exportScreenerCsv } from '@/client/features/screener/exportCsv';
import { exportFilingsCsv } from '@/client/features/wire/exportCsv';
import type { ScreenerRow } from '@/worker/db/repository';

function makeScreenerRow(overrides: Partial<ScreenerRow> = {}): ScreenerRow {
  return {
    id: 'sec-test-1',
    shareClassFigi: 'BBG001S5N8V8',
    isin: 'US0000000001',
    name: 'Acme Value Corp',
    countryCode: 'US',
    region: 'North America',
    gicsSector: 'Energy',
    gicsIndustry: 'Integrated Oil & Gas',
    etfOverlapCount: 4,
    valueStyleTags: ['deep_absolute_value'],
    piotroskiFScore: 7,
    piotroskiSignals: {
      roaPositive: true,
      cfoPositive: true,
      roaImproving: true,
      accrualQuality: true,
      leverageDecreasing: true,
      liquidityImproving: true,
      noDilution: true,
      grossMarginImproving: false,
      assetTurnoverImproving: false,
    },
    fwdPe: 9.5,
    pbRatio: 1.2,
    evToCfo: 6.4,
    fcfYieldPct: 8.1,
    dividendYieldPct: 3.5,
    buybackYieldPct: 2.0,
    shareholderYieldPct: 5.5,
    marketCapUsdBillions: 25.4,
    dayChangePct: 0.75,
    updatedAt: '2026-12-24T00:00:00Z',
    primaryListing: {
      id: 'lst-test-1',
      securityId: 'sec-test-1',
      mic: 'XNYS',
      exchangeName: 'NYSE',
      localTicker: 'ACME',
      currency: 'USD',
      ianaTimezone: 'America/New_York',
      isPrimary: true,
      delayType: 'REALTIME_CBOE',
      lastPrice: 42.5,
      dayChangePct: 0.75,
    },
    etfMemberships: [{ etfTicker: 'VLUE', weightPct: 1.2 }],
    thesisStatus: 'intact',
    displayPrice: 42.5,
    displayCurrency: 'USD',
    ...overrides,
  };
}

describe('escapeCsvCell', () => {
  it('returns empty string for null and undefined', () => {
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
  });

  it('preserves plain numbers including negative numeric values without formula prefix', () => {
    expect(escapeCsvCell(0)).toBe('0');
    expect(escapeCsvCell(42.5)).toBe('42.5');
    expect(escapeCsvCell(-12.4)).toBe('-12.4');
    expect(escapeCsvCell(-0.01)).toBe('-0.01');
  });

  it('neutralizes leading spreadsheet formula characters on strings', () => {
    expect(escapeCsvCell('=1+1')).toBe(`"'=1+1"`);
    expect(escapeCsvCell('+TEST')).toBe(`"'+TEST"`);
    expect(escapeCsvCell('-1')).toBe(`"'-1"`);
    expect(escapeCsvCell('@SUM(1,1)')).toBe(`"'@SUM(1,1)"`);
    expect(escapeCsvCell('\t123')).toBe(`"'\t123"`);
    expect(escapeCsvCell('\r123')).toBe(`"'\r123"`);
  });

  it('neutralizes formula triggers preceded by leading whitespace', () => {
    expect(escapeCsvCell(' =1+1')).toBe(`"' =1+1"`);
    expect(escapeCsvCell('   +TEST')).toBe(`"'   +TEST"`);
    expect(escapeCsvCell('\t=1+1')).toBe(`"'\t=1+1"`);
    expect(escapeCsvCell('\r=1+1')).toBe(`"'\r=1+1"`);
    expect(escapeCsvCell('  -1')).toBe(`"'  -1"`);
    expect(escapeCsvCell(' @SUM(1,1)')).toBe(`"' @SUM(1,1)"`);
  });

  it('escapes embedded double quotes and quotes cells with commas or newlines per RFC 4180', () => {
    expect(escapeCsvCell('Energy",=2+2')).toBe(`"Energy"",=2+2"`);
    expect(escapeCsvCell('Acme, Inc.')).toBe(`"Acme, Inc."`);
    expect(escapeCsvCell('Line1\nLine2')).toBe(`"Line1\nLine2"`);
    expect(escapeCsvCell('=HYPERLINK("https://example.com","click")')).toBe(
      `"'=HYPERLINK(""https://example.com"",""click"")"`,
    );
  });

  it('leaves safe plain strings unquoted', () => {
    expect(escapeCsvCell('AAPL')).toBe('AAPL');
    expect(escapeCsvCell('Apple Inc.')).toBe('Apple Inc.');
    expect(escapeCsvCell('US')).toBe('US');
  });
});

describe('exportScreenerCsv', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('neutralizes formula payloads and escapes embedded quotes/commas while keeping negative metrics numeric', async () => {
    let capturedBlob: Blob | null = null;
    const clickSpy = vi.fn();
    const anchor = { href: '', download: '', click: clickSpy };

    const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      capturedBlob = obj as Blob;
      return 'blob:test-url';
    });
    const revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal('document', {
      createElement: vi.fn(() => anchor),
    });

    const row = makeScreenerRow({
      name: '=1+1',
      shareClassFigi: '=FIGI1',
      countryCode: 'US',
      gicsSector: 'Energy",=2+2',
      displayPrice: 42.5,
      displayCurrency: 'USD',
      fwdPe: -12.4,
      pbRatio: 1.1,
      evToCfo: -8.2,
      fcfYieldPct: -3.5,
      shareholderYieldPct: -1.2,
      piotroskiFScore: 6,
      etfOverlapCount: 3,
      thesisStatus: 'watch_caution',
      primaryListing: {
        id: 'lst-test-1',
        securityId: 'sec-test-1',
        mic: 'XNYS',
        exchangeName: 'NYSE',
        localTicker: '+TEST',
        currency: 'USD',
        ianaTimezone: 'America/New_York',
        isPrimary: true,
        delayType: 'REALTIME_CBOE',
        lastPrice: 42.5,
        dayChangePct: 0.75,
      },
    });

    exportScreenerCsv([row], 'USD');

    expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:test-url');
    expect(anchor.download).toBe('value-prism-screener-usd.csv');
    expect(capturedBlob).not.toBeNull();

    const csvText = await capturedBlob!.text();
    const [headerLine, dataLine] = csvText.split('\n');

    expect(headerLine).toBe(
      'Ticker,Name,FIGI,Country,MIC,Sector,Price,Currency,Fwd_PE,PB,EV_CFO,FCF_Yield_Pct,Shareholder_Yield_Pct,Piotroski_FScore,ETF_Overlap,Thesis_Status',
    );
    expect(dataLine).toBe(
      `"'+TEST","'=1+1","'=FIGI1",US,XNYS,"Energy"",=2+2",42.5,USD,-12.4,1.1,-8.2,-3.5,-1.2,6,3,watch_caution`,
    );
  });

  it('neutralizes leading whitespace before formula characters across exported rows', async () => {
    let capturedBlob: Blob | null = null;
    const anchor = { href: '', download: '', click: vi.fn() };

    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      capturedBlob = obj as Blob;
      return 'blob:test-url-2';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal('document', {
      createElement: vi.fn(() => anchor),
    });

    const row = makeScreenerRow({
      name: ' =1+1',
      gicsSector: '\t@SUM(1,1)',
      primaryListing: {
        id: 'lst-test-2',
        securityId: 'sec-test-1',
        mic: 'XNYS',
        exchangeName: 'NYSE',
        localTicker: '\r-1',
        currency: 'EUR',
        ianaTimezone: 'America/New_York',
        isPrimary: true,
        delayType: 'REALTIME_CBOE',
        lastPrice: 10,
        dayChangePct: 0,
      },
    });

    exportScreenerCsv([row], 'EUR');

    const csvText = await capturedBlob!.text();
    const lines = csvText.split('\n');
    expect(anchor.download).toBe('value-prism-screener-eur.csv');
    expect(lines[1]).toContain(`"'\r-1"`);
    expect(lines[1]).toContain(`"' =1+1"`);
    expect(lines[1]).toContain(`"'\t@SUM(1,1)"`);
  });
});

describe('exportFilingsCsv (Track B4)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('exports regulatory filings with formula neutralization and expected headers', async () => {
    let capturedBlob: Blob | null = null;
    const anchor = { href: '', download: '', click: vi.fn() };
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      capturedBlob = obj as Blob;
      return 'blob:filings-url';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal('document', { createElement: vi.fn(() => anchor) });

    exportFilingsCsv([
      {
        id: 'fil-1',
        securityId: 'sec-1',
        shareClassFigi: 'BBG001S5N8V8',
        primaryTicker: 'SHEL',
        securityName: 'Shell plc',
        countryCode: 'GB',
        regime: 'UK_RNS',
        docCode: 'RNS',
        title: '=HYPERLINK("https://evil.example")',
        filedAt: '2026-12-20T00:00:00.000Z',
        sourceUrl: 'https://example.com/filing',
        catalystTag: 'buyback',
        aiSummary: 'Summary, with comma',
        aiProvenance: {
          aiGenerated: true,
          modelId: 'gemini-3.5-flash-lite',
          generatedAt: '2026-12-20T00:00:00.000Z',
          sourceUrls: ['https://example.com/filing'],
          regulation: 'EU_AI_ACT_ART_50',
          disclosureLabel: 'AI-Generated · gemini-3.5-flash-lite',
        },
      },
    ]);

    expect(anchor.download).toBe('value-prism-filings.csv');
    const csvText = await capturedBlob!.text();
    const [headerLine, dataLine] = csvText.split('\n');
    expect(headerLine).toBe('ID,Regime,Doc_Code,Ticker,Security_Name,Country,Filed_At,Catalyst,Title,AI_Summary,Source_URL');
    expect(dataLine).toContain(`"'=HYPERLINK(""https://evil.example"")"`);
    expect(dataLine).toContain('"Summary, with comma"');
  });
});
