import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AccessibleChartFrame } from '@/client/components/charts/AccessibleChartFrame';

describe('AccessibleChartFrame', () => {
  const baseProps = {
    ariaLabel: 'Price and volume chart (USD), 3M',
    summary: '3M range · 2 trading days · $10.00 → $11.00 (+10.00%)',
    tableCaption: 'Daily price, volume, return, and event markers table',
    range: '3M' as const,
    onRangeChange: () => {},
    headerLeft: createElement('span', null, 'Price & Volume (USD)'),
    columns: [
      { key: 'date', header: 'Date', align: 'left' as const },
      { key: 'close', header: 'Close', align: 'right' as const },
    ],
    rows: [
      { key: '2026-12-18', cells: { date: '2026-12-18', close: '$11.00' } },
      { key: '2026-12-17', cells: { date: '2026-12-17', close: '$10.00' } },
    ],
  };

  it('renders a figure region landmark, figcaption summary, aria-pressed range controls, and collapsed table by default', () => {
    const html = renderToStaticMarkup(
      createElement(AccessibleChartFrame, {
        ...baseProps,
        children: createElement(
          'div',
          { 'data-testid': 'canvas-host' },
          createElement('a', { id: 'tv-attr-logo', href: 'https://www.tradingview.com/' }, 'TradingView'),
        ),
      }),
    );

    expect(html).toContain('<figure role="region" aria-label="Price and volume chart (USD), 3M"');
    expect(html).not.toContain('role="img"');
    expect(html).toContain('<figcaption');
    expect(html).toContain('3M range · 2 trading days · $10.00 → $11.00 (+10.00%)');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls=');
    // Table is closed by default to keep visual chart density compact.
    expect(html).not.toContain('<table');
  });

  it('renders a semantic table with caption, thead, th[scope="col"], and formatted rows when expanded', () => {
    const html = renderToStaticMarkup(
      createElement(AccessibleChartFrame, {
        ...baseProps,
        defaultExpanded: true,
        children: createElement('div', { 'data-testid': 'canvas-host' }),
      }),
    );

    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('<table');
    expect(html).toContain('<caption class="sr-only">Daily price, volume, return, and event markers table</caption>');
    expect(html).toContain('<thead');
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('2026-12-18');
    expect(html).toContain('$11.00');
  });

  it('wraps both ValuePrismChart and CompareReturnChart without role="img" while keeping attributionLogo: true', () => {
    const chartsDir = path.resolve(process.cwd(), 'src/client/components/charts');
    for (const file of ['ValuePrismChart.tsx', 'CompareReturnChart.tsx']) {
      const content = fs.readFileSync(path.join(chartsDir, file), 'utf8');
      expect(content, `${file} must use AccessibleChartFrame`).toContain('AccessibleChartFrame');
      expect(content, `${file} must preserve attributionLogo: true`).toContain('attributionLogo: true');
      expect(content, `${file} must not place role="img" on chart container`).not.toContain('role="img"');
    }
  });
});
