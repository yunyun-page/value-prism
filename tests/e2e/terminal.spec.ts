import { expect, test, type ConsoleMessage } from '@playwright/test';

/**
 * The header dual logo loads its mark from yunyun.page (logo-mark.svg / favicon.svg).
 * In offline/sandboxed runs that decorative external image may fail to load and log a
 * "Failed to load resource" console error, but it is not an application error (the 22px
 * header link box and its aria-label remain). Exclude only errors originating from
 * yunyun.page resources; every other console error still fails these tests.
 */
function isYunyunHubResourceError(msg: ConsoleMessage): boolean {
  try {
    const { hostname } = new URL(msg.location().url);
    return hostname === 'yunyun.page' || hostname.endsWith('.yunyun.page');
  } catch {
    return false;
  }
}

test.describe('Value Prism Global Terminal E2E', () => {
  test('renders all 5 routes with zero console errors & TradingView v5 canvas', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !isYunyunHubResourceError(msg)) consoleErrors.push(msg.text());
    });

    // 1. Global Value Pulse (/)
    await page.goto('/');
    await expect(page.getByText('Value Prism', { exact: true })).toBeVisible();
    // Dual-logo header brand: [Yunyun hub] / [Value Prism], and no floating hub widget.
    const hubLink = page.getByRole('link', { name: '윤윤 서비스 허브로 이동' });
    await expect(hubLink).toBeVisible();
    await expect(hubLink).toHaveAttribute('href', 'https://yunyun.page');
    await expect(hubLink.locator('img')).toHaveAttribute('src', /yunyun\.page\/(logo-mark|favicon)\.svg/);
    await expect(page.locator('script[src*="yunyun.page/nav.js"]')).toHaveCount(0);
    await expect(page.getByText('Global Developed Value Universe Map')).toBeVisible();
    // No Gemini pill badge in the header (removed in the header simplification);
    // AI disclosure lives on the briefing card's provenance badge instead.
    await expect(page.getByText('Gemini API: OFF')).toHaveCount(0);

    // 2. Screener (/screener) + Currency Toggle + Watchlist
    await page.goto('/screener');
    await expect(page.getByText('Multi-Exchange Developed Value Screener')).toBeVisible();
    await page.getByRole('button', { name: 'USD (ECB FX)' }).click();
    await expect(page.getByText(/23 MSCI World markets/)).toBeVisible();

    // 3. Equity Workbench (/stocks/BBG001S5V8V9) + TradingView v5 Canvas (no Copilot/forensic UI)
    await page.goto('/stocks/BBG001S5V8V9');
    await expect(page.getByRole('heading', { name: 'Shell plc' })).toBeVisible();
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(page.getByText(/Run Quarterly Forensic Audit/i)).toHaveCount(0);
    await expect(page.getByText('Value Prism 리서치 코파일럿')).toHaveCount(0);
    await expect(page.getByText('Value Prism Research Copilot')).toHaveCount(0);

    // 4. Anchor ETFs (/etfs) -> click IWVL -> dedicated /etfs/IWVL detail page -> Open in Screener
    await page.goto('/etfs');
    await expect(page.getByRole('heading', { name: /Anchor Global Value ETFs/i })).toBeVisible();
    await expect(page.getByText('Indexed / Declared')).toBeVisible();
    await page.locator('table a[href="/etfs/IWVL"]').first().click();
    await expect(page).toHaveURL(/\/etfs\/IWVL$/);
    await expect(page.getByText('GICS Sector Allocation (Indexed Constituents)')).toBeVisible();
    await page.getByRole('link', { name: 'Open Holdings in Screener' }).click();
    await expect(page).toHaveURL(/\/screener\?etfs=IWVL$/);

    // 5. Catalyst Wire (/wire)
    await page.goto('/wire');
    await expect(page.getByText('Daily Ingestion & Gemini Batch Pipeline')).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('isolates lazy-route load failures in the route ErrorBoundary instead of white-screening', async ({ page }) => {
    await page.route('**/ScreenerPage.tsx*', (route) => route.abort());
    await page.goto('/screener');
    await expect(page.getByRole('heading', { name: 'This view failed to render' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry View' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to Pulse' })).toBeVisible();
  });

  test('quick search finds Toyota and opens its workbench', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Global Developed Value Universe Map' })).toBeVisible();
    await page.getByRole('button', { name: 'Open quick equity search' }).click();
    await page.getByPlaceholder('Search ticker, FIGI, or company…').fill('toyota');
    // Modal hit accessible name concatenates ticker+name without separator (unique vs treemap tile).
    const hit = page.getByRole('option', { name: /7203Toyota Motor Corporation/ });
    await expect(hit).toBeVisible();
    await hit.click();
    await expect(page).toHaveURL(/\/stocks\//);
    await expect(page.getByRole('heading', { name: 'Toyota Motor Corporation' })).toBeVisible();
  });

  test('auth tier cycles Guest → Free → Pro and locale toggle switches UI to Korean', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Global Developed Value Universe Map')).toBeVisible();

    // Guest → Free (5/day) → Pro (50/day demo identity outside production)
    await page.getByRole('button', { name: 'Guest' }).click();
    await expect(page.getByRole('button', { name: 'Free (5/d)' })).toBeVisible();
    await page.getByRole('button', { name: 'Free (5/d)' }).click();
    await expect(page.getByRole('button', { name: 'Pro (50/d)' })).toBeVisible();

    // EN → KO toggle re-renders dictionary strings
    await page.getByRole('button', { name: 'Toggle UI language between English and Korean' }).click();
    await expect(page.getByText('글로벌 선진 가치주 유니버스 맵')).toBeVisible();
  });

  test('renders Pulse FX/Movers, ETF Overlap/X-Ray, Screener presets to Compare, Chart SMA/Area, and Ctrl+K ETF search', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !isYunyunHubResourceError(msg)) consoleErrors.push(msg.text());
    });

    // Pulse FX Strip & Market Movers
    await page.goto('/');
    await expect(page.getByText('ECB FX Reference Rates (Base USD)')).toBeVisible();
    await expect(page.getByText('Market Movers & Value Leaders')).toBeVisible();

    // ETFs Pairwise Overlap & Portfolio X-Ray
    await page.goto('/etfs');
    await expect(page.getByText('Interactive Portfolio X-Ray (Look-Through)')).toBeVisible();
    await expect(page.getByText('7×7 Anchor ETF Pairwise Overlap Matrix')).toBeVisible();

    // Screener Presets + Checkboxes -> /compare
    await page.goto('/screener');
    await page.getByRole('button', { name: 'Consensus Global (≥3 ETFs)' }).click();
    const checkboxes = page.locator('tbody input[type="checkbox"]');
    await expect(checkboxes.first()).toBeVisible();
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();
    await page.getByRole('link', { name: /Compare Selected \(2\)/ }).click();
    await expect(page).toHaveURL(/\/compare\?figis=/);
    await expect(page.getByText('Side-by-Side Value Equity Comparison')).toBeVisible();
    await expect(page.locator('canvas').first()).toBeVisible();

    // Stock Workbench SMA / Area / 52W Range / 5-Axis Factor Card
    await page.goto('/stocks/BBG001S5V8V9');
    await expect(page.getByText('1Y Trading Range')).toBeVisible();
    await expect(page.getByText('Value Prism 5-Axis Quantitative Percentile')).toBeVisible();
    await page.getByRole('button', { name: 'SMA 20' }).click();
    await page.getByRole('button', { name: 'area' }).click();

    // Quick Search ETF hit via keyboard Enter
    await page.getByRole('button', { name: 'Open quick equity search' }).click();
    const searchInput = page.getByPlaceholder('Search ticker, FIGI, or company…');
    await searchInput.fill('IWVL');
    await expect(page.getByRole('option', { name: /IWVLiShares Edge MSCI World Value/ })).toBeVisible();
    await searchInput.press('Enter');
    await expect(page).toHaveURL(/\/etfs\/IWVL$/);

    expect(consoleErrors).toEqual([]);
  });

  test('renders primary views at a 375px mobile viewport without page-level horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const routes: Array<{ path: string; heading: string }> = [
      { path: '/', heading: 'Global Developed Value Universe Map' },
      { path: '/screener', heading: 'Multi-Exchange Developed Value Screener' },
      { path: '/stocks/BBG001S5V8V9', heading: 'Shell plc' },
      { path: '/etfs', heading: 'Anchor Global Value ETFs' },
      { path: '/etfs/IWVL', heading: 'GICS Sector Allocation (Indexed Constituents)' },
      { path: '/wire', heading: 'Daily Ingestion & Gemini Batch Pipeline' },
      { path: '/sync', heading: 'API Sync & Health Status' },
    ];
    for (const route of routes) {
      await page.goto(route.path);
      await expect(page.getByText(route.heading).first()).toBeVisible();
      // The dual-logo hub link stays visible and the header does not wrap at 375px.
      await expect(page.getByRole('link', { name: '윤윤 서비스 허브로 이동' })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${route.path} overflows 375px viewport by ${overflow}px`).toBeLessThanOrEqual(0);
    }
  });

  test('shows a retryable error state instead of an infinite skeleton when the pulse API fails', async ({ page }) => {
    await page.route('**/api/pulse', (route) => route.abort());
    await page.goto('/');
    await expect(page.getByText('Failed to load data. Please check your connection and try again.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  });

  test('updates canonical URL, title, and meta description per route (SEO shell consistency)', async ({ page }) => {
    await page.goto('/etfs/IWVL');
    await expect(page.getByText('GICS Sector Allocation (Indexed Constituents)')).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://valueprism.yunyun.page/etfs/IWVL',
    );
    await expect(page).toHaveTitle(/Value Prism — ETFs/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /IWVL anchor ETF holdings/);
    // Social cards must follow the route, not the static home-page shell tags.
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      'https://valueprism.yunyun.page/etfs/IWVL',
    );
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /Value Prism — ETFs/);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', /IWVL anchor ETF/);
    await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute('content', /Value Prism — ETFs/);

    await page.goto('/this-route-does-not-exist');
    await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible();
    await expect(page).toHaveTitle('Value Prism — Page Not Found');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://valueprism.yunyun.page/this-route-does-not-exist',
    );
  });

  test('renders all 7 anchor ETFs in the KPI strip from /api/pulse with zero /api/anchor-etfs requests', async ({ page }) => {
    const apiPaths: string[] = [];
    page.on('request', (req) => {
      const { pathname } = new URL(req.url());
      if (pathname.startsWith('/api/')) {
        apiPaths.push(pathname);
      }
    });

    await page.goto('/');
    const kpiStrip = page.getByRole('region', { name: 'Key Market KPIs' });
    await expect(kpiStrip).toBeVisible();
    await expect(kpiStrip.getByText(/\d+\/7 UP/i)).toBeVisible();

    const anchorTickers = ['IWVL', 'XDEV', 'EFV', 'VLUE', 'VTV', 'DFIV', 'AVDV'];
    for (const ticker of anchorTickers) {
      await expect(kpiStrip.getByRole('link', { name: new RegExp(`^${ticker}\\b`) })).toBeVisible();
    }

    expect(apiPaths).toContain('/api/pulse');
    expect(apiPaths).not.toContain('/api/anchor-etfs');
  });

  test('renders the sync status page with per-source operational status and last sync times', async ({ page }) => {
    await page.goto('/sync');
    await expect(page.getByRole('heading', { name: 'API Sync & Health Status' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Status', exact: true })).toBeVisible();
    await expect(page.getByText('Last checked').first()).toBeVisible();
    await expect(page.getByText('ECB FX Reference Rates')).toBeVisible();
    await expect(page.getByText('Google Gemini')).toBeVisible();
    await expect(page.getByText('Last sync').first()).toBeVisible();
    await expect(page.getByText('Recent Sync Runs')).toBeVisible();
  });

  test('exposes accessible filter groups, sortable column headers, watchlist toggle states, and polite live regions on /screener', async ({ page }) => {
    await page.goto('/screener');
    await expect(page.getByText('Multi-Exchange Developed Value Screener')).toBeVisible();
    await expect(page.locator('tbody tr').first()).toBeVisible();

    // 1. Zero orphaned <label> elements on the page.
    const orphanedLabels = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('label')).filter(
        (el) => !el.htmlFor && !el.querySelector('input, select, textarea'),
      ).length;
    });
    expect(orphanedLabels).toBe(0);

    // 2. Currency toggle group + 7 filter chip groups expose role="group" with accessible names.
    await expect(page.getByRole('group', { name: 'Display currency' })).toBeVisible();
    const filterGroupNames = [
      'Piotroski F-Score Guard',
      'Min ETF Overlap',
      'Regions',
      'GICS Sectors',
      'Developed Markets',
      'Anchor ETF Membership',
      'Value Prism Style',
    ];
    for (const groupName of filterGroupNames) {
      const group = page.getByRole('group', { name: groupName });
      await expect(group).toBeVisible();
      const buttons = group.getByRole('button');
      const count = await buttons.count();
      expect(count).toBeGreaterThan(0);
      for (let i = 0; i < count; i++) {
        const pressed = await buttons.nth(i).getAttribute('aria-pressed');
        expect(['true', 'false']).toContain(pressed);
      }
    }

    // Toggling a multi-select filter chip updates aria-pressed without stealing focus.
    const energyChip = page.getByRole('group', { name: 'GICS Sectors' }).getByRole('button', { name: 'Energy', exact: true });
    await expect(energyChip).toHaveAttribute('aria-pressed', 'false');
    await energyChip.click();
    await expect(energyChip).toHaveAttribute('aria-pressed', 'true');
    await expect(energyChip).toBeFocused();
    await expect(page.locator('[role="status"][aria-live="polite"]').filter({ hasText: /Showing/ })).toBeVisible();
    await energyChip.click();
    await expect(energyChip).toHaveAttribute('aria-pressed', 'false');

    // 3. All 10 <th> cells have scope="col" and 6 sortable headers manage aria-sort.
    const thCount = await page.locator('thead th').count();
    expect(thCount).toBe(10);
    const scopedThCount = await page.locator('thead th[scope="col"]').count();
    expect(scopedThCount).toBe(10);
    expect(await page.locator('thead th[aria-sort]').count()).toBe(6);

    const fwdPeButton = page.getByRole('button', { name: 'Fwd P/E' });
    const fwdPeHeader = page.locator('thead th', { hasText: 'Fwd P/E' });
    await expect(fwdPeHeader).toHaveAttribute('aria-sort', 'none');
    await fwdPeButton.click();
    await expect(fwdPeHeader).toHaveAttribute('aria-sort', 'descending');
    await expect(fwdPeButton).toBeFocused();
    await expect(page.locator('[role="status"][aria-live="polite"]').filter({ hasText: 'Sorted by Fwd P/E, descending' })).toHaveCount(1);
    await fwdPeButton.click();
    await expect(fwdPeHeader).toHaveAttribute('aria-sort', 'ascending');
    await expect(page.locator('[role="status"][aria-live="polite"]').filter({ hasText: 'Sorted by Fwd P/E, ascending' })).toHaveCount(1);

    // 4. Watchlist star button exposes aria-pressed and toggles cleanly.
    const firstStar = page.locator('tbody tr').first().locator('button[aria-label^="Watchlist:"]');
    const initialPressed = await firstStar.getAttribute('aria-pressed');
    expect(['true', 'false']).toContain(initialPressed);
    await firstStar.click();
    await expect(firstStar).toHaveAttribute('aria-pressed', initialPressed === 'true' ? 'false' : 'true');

    // 5. Compare bar live region is mounted before first selection, updates on select, and announces on Clear.
    const compareLiveRegions = page.locator('[role="status"][aria-live="polite"][aria-atomic="true"]');
    expect(await compareLiveRegions.count()).toBeGreaterThanOrEqual(4);
    const checkboxes = page.locator('tbody input[type="checkbox"]');
    await checkboxes.nth(0).check();
    await expect(compareLiveRegions.filter({ hasText: '1 / 4 selected for Side-by-Side Comparison (select at least 2)' })).toHaveCount(1);
    await checkboxes.nth(1).check();
    await expect(compareLiveRegions.filter({ hasText: '2 / 4 selected for Side-by-Side Comparison' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(compareLiveRegions.filter({ hasText: 'Comparison selection cleared. 0 / 4 selected.' })).toHaveCount(1);

    // 6. Copy Filter Link announces confirmation politely.
    await page.getByRole('button', { name: 'Copy Filter Link' }).click();
    await expect(compareLiveRegions.filter({ hasText: 'Link Copied' })).toHaveCount(1);
  });
});
