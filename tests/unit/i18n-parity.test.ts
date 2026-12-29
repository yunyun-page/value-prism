import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { AiProvenanceBadge } from '@/client/components/compliance/AiProvenanceBadge';
import { MarketDelayBadge } from '@/client/components/compliance/MarketDelayBadge';
import { ProgressMeter } from '@/client/components/ProgressMeter';
import { ValueTrapCard } from '@/client/features/stock-workbench/components/ValueTrapCard';
import { SyncRunHistory } from '@/client/features/sync/components/SyncRunHistory';
import {
  clearLocaleDictionaryCache,
  formatTranslation,
  getCachedLocaleDictionary,
  I18nProvider,
  loadLocaleDictionary,
  setLocaleDictionary,
  useI18n,
  type Locale,
  type TranslationKey,
  type TranslationParams,
} from '@/client/lib/i18n';
import en from '@/client/lib/locales/en';
import ko from '@/client/lib/locales/ko';
import type { SyncHealthReport, ValueTrapReport } from '@/shared/types';
import { assertBuildPresent } from '../helpers/assertBuildPresent';

const DICTIONARY: Record<Locale, Record<TranslationKey, string>> = { en, ko };

function extractPlaceholders(value: string): string[] {
  return [...new Set(Array.from(value.matchAll(/\{(\w+)\}/g), (m) => m[1]))].sort();
}

function collectFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

const STATIC_IMPORT_RE = /^\s*import\s+(?!type\b)[\s\S]*?\bfrom\s+['"]([^'"]+)['"]/gm;

describe('i18n dictionary parity', () => {
  afterEach(() => {
    // Restore the preloaded cache so other synchronous SSR unit tests remain unaffected.
    setLocaleDictionary('en', en);
    setLocaleDictionary('ko', ko);
  });

  it('keeps EN and KO key sets identical', () => {
    const enKeys = Object.keys(DICTIONARY.en).sort();
    const koKeys = Object.keys(DICTIONARY.ko).sort();
    expect(koKeys).toEqual(enKeys);
  });

  it('has no empty translations', () => {
    for (const [locale, dict] of Object.entries(DICTIONARY)) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim(), `${locale}.${key} is empty`).not.toBe('');
      }
    }
  });

  it('keeps {token} placeholder sets identical between EN and KO for every key', () => {
    for (const key of Object.keys(DICTIONARY.en) as TranslationKey[]) {
      const enTokens = extractPlaceholders(DICTIONARY.en[key]);
      const koTokens = extractPlaceholders(DICTIONARY.ko[key] ?? '');
      expect(koTokens, `Placeholder mismatch for key "${key}"`).toEqual(enTokens);
    }
  });

  it('interpolates {token} placeholders in both EN and KO and preserves fallback behavior', () => {
    expect(formatTranslation('Hello {name}, {count} items', { name: 'Shell', count: 2 })).toBe(
      'Hello Shell, 2 items',
    );
    expect(formatTranslation('Unmatched {missing} token', { other: 1 })).toBe('Unmatched {missing} token');

    function Probe({ tKey, params }: { tKey: TranslationKey; params?: TranslationParams }) {
      const { t } = useI18n();
      return createElement('span', null, t(tKey, params));
    }

    const enHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        { initialLocale: 'en', children: createElement(Probe, { tKey: 'screener.selectForComparison', params: { name: 'Shell plc' } }) },
      ),
    );
    expect(enHtml).toBe('<span>Select Shell plc for comparison</span>');

    const koHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        { initialLocale: 'ko', children: createElement(Probe, { tKey: 'screener.selectForComparison', params: { name: 'Shell plc' } }) },
      ),
    );
    expect(koHtml).toBe('<span>비교 대상으로 Shell plc 선택</span>');

    const missingKeyHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        {
          initialLocale: 'ko',
          children: createElement(Probe, {
            tKey: 'unknown.key.{n}' as TranslationKey,
            params: { n: 3 },
          }),
        },
      ),
    );
    expect(missingKeyHtml).toBe('<span>unknown.key.3</span>');

    const enValueTextHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        { initialLocale: 'en', children: createElement(Probe, { tKey: 'etfs.allocationWeightValueText', params: { pct: '29' } }) },
      ),
    );
    expect(enValueTextHtml).toBe('<span>29% portfolio weight</span>');

    const koValueTextHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        { initialLocale: 'ko', children: createElement(Probe, { tKey: 'etfs.allocationWeightValueText', params: { pct: '29' } }) },
      ),
    );
    expect(koValueTextHtml).toBe('<span>포트폴리오 비중 29%</span>');
  });

  it('localizes ProgressMeter, MarketDelayBadge, and AiProvenanceBadge in Korean mode', () => {
    const meterKo = renderToStaticMarkup(
      createElement(
        I18nProvider,
        {
          initialLocale: 'ko',
          children: createElement(ProgressMeter, {
            value: 250,
            max: 800,
            label: 'Twelve Data 크레딧',
          }),
        },
      ),
    );
    expect(meterKo).toContain('aria-valuetext="800 중 250 (31%)"');

    const delayKo = renderToStaticMarkup(
      createElement(
        I18nProvider,
        {
          initialLocale: 'ko',
          children: createElement(MarketDelayBadge, {
            delayType: 'DELAYED_15M',
            ianaTimezone: 'Europe/London',
            mic: 'XLON',
          }),
        },
      ),
    );
    expect(delayKo).toContain('15분 지연');

    const aiKo = renderToStaticMarkup(
      createElement(
        I18nProvider,
        {
          initialLocale: 'ko',
          children: createElement(AiProvenanceBadge, {
            provenance: {
              aiGenerated: true,
              modelId: 'gemini-3-flash-preview',
              generatedAt: '2026-04-01T00:00:00Z',
              sourceUrls: [],
              regulation: 'EU_AI_ACT_ART_50',
              disclosureLabel: 'AI-Generated',
            },
          }),
        },
      ),
    );
    expect(aiKo).toContain('AI 생성');
  });

  it('localizes ValueTrapCard UI chrome and marks dynamic English AI prose with lang="en" in Korean mode only', () => {
    const report: ValueTrapReport = {
      id: 'vtr-shell',
      securityId: 'sec-shell',
      thesisStatus: 'strengthening',
      bullCaseSummary: 'Strong free cash flow conversion supports ongoing buybacks.',
      bearCaseAndTrapRisks: ['Commodity price cyclicality'],
      capitalAllocationScore: 'strong',
      keyCatalystsNext12m: ['Q2 LNG volume ramp'],
      missingContextFlags: ['No forward hedging schedule disclosed'],
      citations: [],
      generatedAt: '2026-04-01T00:00:00Z',
      aiProvenance: {
        aiGenerated: true,
        modelId: 'gemini-3-flash-preview',
        generatedAt: '2026-04-01T00:00:00Z',
        sourceUrls: [],
        regulation: 'EU_AI_ACT_ART_50',
        disclosureLabel: 'AI-Generated',
      },
    };

    const koHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        { initialLocale: 'ko', children: createElement(ValueTrapCard, { report }) },
      ),
    );
    expect(koHtml).toContain('가치 테시스 대 가치 함정 진단');
    expect(koHtml).toContain('EU AI Act 제50조');
    expect(koHtml).toContain('강세 논거 및 가치 동인');
    expect(koHtml).toContain('약세 논거 및 가치 함정 위험');
    expect(koHtml).toContain('향후 12개월 촉매');
    expect(koHtml).toContain('명시적 누락 맥락 플래그 (환각 방지)');
    expect(koHtml).toContain('lang="en"');

    const enHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        { initialLocale: 'en', children: createElement(ValueTrapCard, { report }) },
      ),
    );
    expect(enHtml).toContain('Value Thesis vs. Value Trap');
    expect(enHtml).not.toContain('lang="en"');
  });

  it('localizes SyncRunHistory and marks English stage.detail tooltips with lang="en" in Korean mode only', () => {
    const data = {
      recentRuns: [
        {
          id: 'run-1',
          startedAt: '2026-04-01T06:00:00Z',
          completedAt: '2026-04-01T06:00:02Z',
          status: 'completed',
          triggerSource: 'cron',
          fxUpdated: 12,
          quotesUpdated: 45,
          newsIngested: 0,
          newsGatedOut: 0,
          newsClustersUpserted: 0,
          filingsUpserted: 0,
          briefingsUpdated: 0,
          reportsRefreshed: 0,
          allowlistRejected: 0,
          stepSummary: [
            {
              stage: 'fx_ecb',
              status: 'ok',
              count: 12,
              detail: 'Fetched 12 ECB FX rates',
              durationMs: 120,
            },
          ],
        },
      ],
    } as unknown as SyncHealthReport;

    const nowTick = Date.parse('2026-04-01T06:05:00Z');

    const koHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        { initialLocale: 'ko', children: createElement(SyncRunHistory, { data, nowTick }) },
      ),
    );
    expect(koHtml).toContain('트리거');
    expect(koHtml).toContain('단계');
    expect(koHtml).toContain('완료');
    expect(koHtml).toContain('크론');
    expect(koHtml).toContain('ECB 환율 · 정상 · 12');
    expect(koHtml).toContain('aria-expanded="false"');
    expect(koHtml).toContain('aria-controls=');
    expect(koHtml).not.toContain('title=');

    const enHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        { initialLocale: 'en', children: createElement(SyncRunHistory, { data, nowTick }) },
      ),
    );
    expect(enHtml).toContain('Trigger');
    expect(enHtml).not.toContain('lang="en"');
    expect(enHtml).not.toContain('lang="ko"');
  });

  it('loads and caches each locale dictionary on demand and supports explicit dictionary prop', async () => {
    clearLocaleDictionaryCache();
    expect(getCachedLocaleDictionary('en')).toBeUndefined();
    expect(getCachedLocaleDictionary('ko')).toBeUndefined();

    const loadedKo = await loadLocaleDictionary('ko');
    expect(loadedKo).toBe(ko);
    expect(getCachedLocaleDictionary('ko')).toBe(ko);
    expect(getCachedLocaleDictionary('en')).toBeUndefined();

    // Subsequent loads resolve from the in-memory cache without loading the other locale.
    const cachedKo = await loadLocaleDictionary('ko');
    expect(cachedKo).toBe(ko);
    expect(getCachedLocaleDictionary('en')).toBeUndefined();

    function Probe({ tKey }: { tKey: TranslationKey }) {
      const { t } = useI18n();
      return createElement('span', null, t(tKey));
    }

    // Explicit dictionary prop works synchronously even when cache is empty.
    clearLocaleDictionaryCache();
    const customHtml = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'en',
        dictionary: { 'custom.greeting': 'Hello Value Prism' },
        children: createElement(Probe, { tKey: 'custom.greeting' as TranslationKey }),
      }),
    );
    expect(customHtml).toBe('<span>Hello Value Prism</span>');
  });

  it('forbids static imports of locale dictionaries in src/client/', () => {
    const clientDir = path.resolve(process.cwd(), 'src/client');
    const clientFiles = collectFiles(clientDir, ['.ts', '.tsx']);
    expect(clientFiles.length).toBeGreaterThan(0);

    for (const file of clientFiles) {
      const content = fs.readFileSync(file, 'utf8');
      for (const match of content.matchAll(STATIC_IMPORT_RE)) {
        const spec = match[1];
        expect(spec, `${file} must not statically import locale dictionary`).not.toMatch(/\/locales\/(en|ko)$/);
      }
    }
  });

  it('emits separate async en and ko chunks and excludes both dictionaries from index-*.js', () => {
    const distClientDir = path.resolve(process.cwd(), '.cloudflare/output/v1/workers/default/assets');
    const distHtmlPath = path.join(distClientDir, 'index.html');
    const assetsDir = path.join(distClientDir, 'assets');
    if (!assertBuildPresent(distHtmlPath) || !fs.existsSync(assetsDir)) {
      return;
    }

    const assetFiles = fs.readdirSync(assetsDir);
    const entryJs = assetFiles.find((f) => /^index-.*\.js$/.test(f));
    const enChunk = assetFiles.find((f) => /^en-.*\.js$/.test(f));
    const koChunk = assetFiles.find((f) => /^ko-.*\.js$/.test(f));

    expect(entryJs, 'Main client entry chunk index-*.js should exist').toBeTruthy();
    expect(enChunk, 'Separate async English locale chunk en-*.js should exist').toBeTruthy();
    expect(koChunk, 'Separate async Korean locale chunk ko-*.js should exist').toBeTruthy();

    const indexHtml = fs.readFileSync(distHtmlPath, 'utf8');
    expect(indexHtml, 'index.html must not eagerly preload en locale chunk').not.toContain(enChunk!);
    expect(indexHtml, 'index.html must not eagerly preload ko locale chunk').not.toContain(koChunk!);

    const entryContent = fs.readFileSync(path.join(assetsDir, entryJs!), 'utf8');
    expect(entryContent).not.toContain('Global Developed Value Universe Map');
    expect(entryContent).not.toContain('Multi-Exchange Developed Value Screener');
    expect(entryContent).not.toContain('글로벌 선진 가치주 유니버스 맵');
    expect(entryContent).not.toContain('선진 6대 거래소 실시간 세션');

    const enContent = fs.readFileSync(path.join(assetsDir, enChunk!), 'utf8');
    expect(enContent).toContain('Global Developed Value Universe Map');
    expect(enContent).not.toContain('글로벌 선진 가치주 유니버스 맵');

    const koContent = fs.readFileSync(path.join(assetsDir, koChunk!), 'utf8');
    expect(koContent).toContain('글로벌 선진 가치주 유니버스 맵');
    expect(koContent).not.toContain('Global Developed Value Universe Map');
  });
});
