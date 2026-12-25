import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DICTIONARY, formatTranslation, I18nProvider, useI18n, type TranslationParams } from '@/client/lib/i18n';

function extractPlaceholders(value: string): string[] {
  return [...new Set(Array.from(value.matchAll(/\{(\w+)\}/g), (m) => m[1]))].sort();
}

describe('i18n dictionary parity', () => {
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
});
