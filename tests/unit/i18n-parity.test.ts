import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearLocaleDictionaryCache,
  formatTranslation,
  getCachedLocaleDictionary,
  I18nProvider,
  loadLocaleDictionary,
  setLocaleDictionary,
  useI18n,
  type Locale,
  type TranslationParams,
} from '@/client/lib/i18n';
import en from '@/client/lib/locales/en';
import ko from '@/client/lib/locales/ko';

const DICTIONARY: Record<Locale, Record<string, string>> = { en, ko };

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
    for (const key of Object.keys(DICTIONARY.en)) {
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

    function Probe({ tKey, params }: { tKey: string; params?: TranslationParams }) {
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
        { initialLocale: 'ko', children: createElement(Probe, { tKey: 'unknown.key.{n}', params: { n: 3 } }) },
      ),
    );
    expect(missingKeyHtml).toBe('<span>unknown.key.3</span>');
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

    function Probe({ tKey }: { tKey: string }) {
      const { t } = useI18n();
      return createElement('span', null, t(tKey));
    }

    // Explicit dictionary prop works synchronously even when cache is empty.
    clearLocaleDictionaryCache();
    const customHtml = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'en',
        dictionary: { 'custom.greeting': 'Hello Value Prism' },
        children: createElement(Probe, { tKey: 'custom.greeting' }),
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
    const distClientDir = path.resolve(process.cwd(), 'dist/client');
    const distHtmlPath = path.join(distClientDir, 'index.html');
    const assetsDir = path.join(distClientDir, 'assets');
    if (!fs.existsSync(distHtmlPath) || !fs.existsSync(assetsDir)) {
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
