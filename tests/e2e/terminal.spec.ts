import AxeBuilder from '@axe-core/playwright';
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
    const hubLink = page.getByRole('link', { name: 'Go to Yunyun Service Hub' });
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
    await expect(page.getByRole('heading', { name: 'Multi-Exchange Developed Value Screener' })).toBeVisible();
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
    await page.getByRole('button', { name: /Search/ }).click();
    await page.getByPlaceholder('Search ticker, FIGI, or company…').fill('toyota');
    // Modal hit accessible name concatenates ticker+name without separator (unique vs treemap tile).
    const hit = page.getByRole('option', { name: /7203Toyota Motor Corporation/ });
    await expect(hit).toBeVisible();
    await hit.click();
    await expect(page).toHaveURL(/\/stocks\//);
    await expect(page.getByRole('heading', { name: 'Toyota Motor Corporation' })).toBeVisible();
  });

  test('quick search uses native dialog with focus containment, Escape hygiene, combobox keyboard nav, and polite status', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Global Developed Value Universe Map' })).toBeVisible();

    const searchTrigger = page.getByRole('button', { name: /Search/ });
    const screenerLink = page.getByRole('link', { name: 'Screener', exact: true }).first();
    const dialog = page.locator('dialog.vp-quick-search-dialog');

    // 1. Pressing Escape while modal is closed must NOT steal focus to searchTriggerRef.
    await screenerLink.focus();
    await expect(screenerLink).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(screenerLink).toBeFocused();
    await expect(dialog).not.toHaveAttribute('open', '');

    // 2. Ctrl+K opens native <dialog> via showModal() and focuses input with visible 2px outline.
    await page.keyboard.press('Control+k');
    await expect(dialog).toHaveAttribute('open', '');
    const combobox = dialog.getByRole('combobox', { name: 'Search ticker, FIGI, or company…' });
    const closeBtn = dialog.getByRole('button', { name: 'Close search' });
    await expect(combobox).toBeFocused();

    const focusOutline = await combobox.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    expect(focusOutline.style).not.toBe('none');
    expect(focusOutline.width).toBeGreaterThanOrEqual(2);

    // 3. Tab and Shift+Tab cycle strictly between search input and close button (no background escape).
    await page.keyboard.press('Tab');
    await expect(closeBtn).toBeFocused();
    await page.keyboard.press('Tab');
    const afterSecondTabInsideDialog = await page.evaluate(() => {
      const dlg = document.querySelector('dialog.vp-quick-search-dialog');
      return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement));
    });
    expect(afterSecondTabInsideDialog).toBe(true);
    await expect(combobox).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(closeBtn).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(combobox).toBeFocused();

    // 4. Escape while open closes native dialog and restores focus to the prior element.
    await page.keyboard.press('Escape');
    await expect(dialog).not.toHaveAttribute('open', '');
    await expect(screenerLink).toBeFocused();

    // 5. Opening from searchTrigger and clicking backdrop closes dialog and restores focus to searchTrigger.
    await searchTrigger.click();
    await expect(dialog).toHaveAttribute('open', '');
    await page.mouse.click(10, 10);
    await expect(dialog).not.toHaveAttribute('open', '');
    await expect(searchTrigger).toBeFocused();

    // 6. Combobox listbox semantics, ArrowDown/ArrowUp/Home/End, polite status region, and Enter navigation.
    await searchTrigger.click();
    await expect(dialog).toHaveAttribute('open', '');

    // Wait for default results to load.
    const options = dialog.getByRole('option');
    await expect(options.first()).toBeVisible();
    const optionCount = await options.count();
    expect(optionCount).toBeGreaterThan(1);

    await expect(combobox).toHaveAttribute('aria-expanded', 'true');
    await expect(combobox).toHaveAttribute('aria-activedescendant', 'quick-search-option-0');

    // All options must have tabIndex === -1 and live inside role="group" inside role="listbox".
    const ariaStructure = await dialog.evaluate((dlg) => {
      const listbox = dlg.querySelector('[role="listbox"]');
      const status = dlg.querySelector('[role="status"][aria-live="polite"]');
      const opts = Array.from(dlg.querySelectorAll('[role="option"]'));
      return {
        hasListbox: Boolean(listbox),
        statusOutsideListbox: Boolean(status && listbox && !listbox.contains(status)),
        allOptionsNonTabbable: opts.every((o) => (o as HTMLElement).tabIndex === -1),
        allOptionsInLabeledGroup: opts.every((o) => {
          const group = o.closest('[role="group"]');
          const labelId = group?.getAttribute('aria-labelledby');
          return Boolean(group && listbox?.contains(group) && labelId && dlg.querySelector(`#${labelId}`));
        }),
      };
    });
    expect(ariaStructure).toEqual({
      hasListbox: true,
      statusOutsideListbox: true,
      allOptionsNonTabbable: true,
      allOptionsInLabeledGroup: true,
    });

    // Polite status announces result counts.
    const statusRegion = dialog.locator('[role="status"][aria-live="polite"]');
    await expect(statusRegion).toContainText(/results/);

    // ArrowDown, End, Home, ArrowUp update aria-activedescendant while keeping focus on combobox.
    await page.keyboard.press('ArrowDown');
    await expect(combobox).toBeFocused();
    await expect(combobox).toHaveAttribute('aria-activedescendant', 'quick-search-option-1');
    await page.keyboard.press('End');
    await expect(combobox).toHaveAttribute('aria-activedescendant', `quick-search-option-${optionCount - 1}`);
    await page.keyboard.press('Home');
    await expect(combobox).toHaveAttribute('aria-activedescendant', 'quick-search-option-0');
    await page.keyboard.press('ArrowUp');
    await expect(combobox).toHaveAttribute('aria-activedescendant', `quick-search-option-${optionCount - 1}`);

    // Zero-match query updates polite status outside listbox and sets aria-expanded="false".
    await combobox.fill('zzzzzz_no_match_999');
    await expect(statusRegion).toContainText('No developed-market value securities matched.');
    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
    await expect(combobox).not.toHaveAttribute('aria-activedescendant', /.+/);

    // Selecting an ETF with Enter navigates without stealing focus back to searchTrigger.
    await combobox.fill('IWVL');
    await expect(dialog.getByRole('option', { name: /IWVLiShares Edge MSCI World Value/ })).toBeVisible();
    await combobox.press('Enter');
    await expect(page).toHaveURL(/\/etfs\/IWVL$/);
    await expect(dialog).not.toHaveAttribute('open', '');
    await expect(searchTrigger).not.toBeFocused();
  });

  test('auth tier cycles Guest → Free → Pro and locale toggle switches UI to Korean', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Global Developed Value Universe Map')).toBeVisible();

    // Guest → Free (5/day) → Pro (50/day demo identity outside production)
    await page.getByRole('button', { name: 'Guest' }).click();
    await expect(page.getByRole('button', { name: 'Free (5/d)' })).toBeVisible();
    await page.getByRole('button', { name: 'Free (5/d)' }).click();
    await expect(page.getByRole('button', { name: 'Pro (50/d)' })).toBeVisible();

    // EN → KO toggle re-renders dictionary strings and localizes hub link
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByText('글로벌 선진 가치주 유니버스 맵')).toBeVisible();
    await expect(page.getByRole('link', { name: '윤윤 서비스 허브로 이동' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'KO', exact: true })).toBeVisible();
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
    await page.getByRole('button', { name: /Search/ }).click();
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
      // Single-row mobile header keeps the brand link and menu trigger visible at 375px.
      await expect(page.getByRole('link', { name: 'Value Prism' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeVisible();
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
    await expect(page).toHaveTitle(/Value Prism — IWVL · .*ETFs/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /IWVL anchor ETF holdings/);
    // Social cards must follow the route, not the static home-page shell tags.
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      'https://valueprism.yunyun.page/etfs/IWVL',
    );
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /Value Prism — IWVL · .*ETFs/);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', /IWVL anchor ETF/);
    await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute('content', /Value Prism — IWVL · .*ETFs/);

    await page.goto('/this-route-does-not-exist');
    await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible();
    await expect(page).toHaveTitle('Value Prism — Page not found');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://valueprism.yunyun.page/this-route-does-not-exist',
    );
  });

  test('supports skip link, named AnchorRibbon landmark, route focus reset, live announcer, and QuickSearch focus handoff', async ({ page }) => {
    // 1. Skip link is first focusable element and moves focus to #main-content on Enter
    await page.goto('/screener');
    await expect(page.getByRole('heading', { name: 'Multi-Exchange Developed Value Screener' })).toBeVisible();
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();

    // 2. AnchorRibbon is exposed as a named <nav> landmark in EN and KO
    await expect(page.getByRole('navigation', { name: '7 Anchor ETFs' })).toBeVisible();
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByRole('navigation', { name: '앵커 ETF 7종' })).toBeVisible();
    await page.getByRole('button', { name: 'KO', exact: true }).click();
    await expect(page.getByRole('navigation', { name: '7 Anchor ETFs' })).toBeVisible();

    // 3. Top navigation moves focus to #main-content and updates polite live announcer
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Compare' }).click();
    await expect(page).toHaveURL(/\/compare$/);
    await expect(page.locator('#main-content')).toBeFocused();
    await expect(page.locator('#route-announcer')).toHaveText('Value Prism — Compare');

    // 4. AnchorRibbon navigation moves focus to #main-content and announces entity ETF title
    await page.getByRole('navigation', { name: '7 Anchor ETFs' }).getByRole('link', { name: /VTV/ }).click();
    await expect(page).toHaveURL(/\/etfs\/VTV$/);
    await expect(page.locator('#main-content')).toBeFocused();
    await expect(page).toHaveTitle(/Value Prism — VTV · Vanguard Value ETF · ETFs/);
    await expect(page.locator('#route-announcer')).toHaveText(/Value Prism — VTV · Vanguard Value ETF · ETFs/);

    // 5. QuickSearch Escape restores focus to search trigger; selecting a result moves focus to #main-content
    const searchTrigger = page.getByRole('button', { name: /Search…/ });
    await searchTrigger.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(searchTrigger).toBeFocused();

    await searchTrigger.click();
    const searchInput = page.getByPlaceholder('Search ticker, FIGI, or company…');
    await searchInput.fill('toyota');
    const hit = page.getByRole('option', { name: /7203Toyota Motor Corporation/ });
    await expect(hit).toBeVisible();
    await hit.click();
    await expect(page).toHaveURL(/\/stocks\//);
    await expect(page.locator('#main-content')).toBeFocused();
    await expect(page).toHaveTitle(/Value Prism — 7203 · Toyota Motor Corporation · Value-Trap Workbench/);
    await expect(page.locator('#route-announcer')).toHaveText(/Value Prism — 7203 · Toyota Motor Corporation · Value-Trap Workbench/);
  });

  test('sets distinct localized titles on detail and 404 routes in English and Korean', async ({ page }) => {
    // /etfs/VTV
    await page.goto('/etfs/VTV');
    await expect(page).toHaveTitle(/Value Prism — VTV · Vanguard Value ETF · ETFs/);
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page).toHaveTitle(/Value Prism — VTV · Vanguard Value ETF · ETF$/);

    // /stocks/BBG001S5SJG6 in Korean then English
    await page.goto('/stocks/BBG001S5SJG6');
    await expect(page).toHaveTitle(/Value Prism — .+ · .+ · 가치 함정 워크벤치/);
    await page.getByRole('button', { name: 'KO', exact: true }).click();
    await expect(page).toHaveTitle(/Value Prism — .+ · .+ · Value-Trap Workbench/);

    // /nonexistent-route in English then Korean
    await page.goto('/nonexistent-route');
    await expect(page).toHaveTitle('Value Prism — Page not found');
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page).toHaveTitle('Value Prism — 페이지를 찾을 수 없음');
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

  test('exposes accessible chart frames, aria-pressed range controls, and keyboard-operable data tables on /stocks and /compare', async ({ page }) => {
    // 1. Stock Workbench (/stocks/BBG001S5V8V9)
    await page.goto('/stocks/BBG001S5V8V9');
    await expect(page.getByRole('heading', { name: 'Shell plc' })).toBeVisible();
    const stockFigure = page.locator('figure[role="region"]').first();
    await expect(stockFigure).toBeVisible();
    await expect(stockFigure.locator('figcaption')).toContainText(/trading days/);
    // Attribution link must remain present and have zero role="img" ancestors.
    const stockAttrLink = stockFigure.locator('a#tv-attr-logo');
    await expect(stockAttrLink).toBeVisible();
    await expect(stockFigure.locator('[role="img"]')).toHaveCount(0);

    // Table is collapsed by default and opens via keyboard Enter.
    const stockTableToggle = stockFigure.getByRole('button', { name: /View data table/ });
    const stockTable = stockFigure.getByRole('table', { name: /Daily price, volume, return, and event markers table/ });
    await expect(stockTableToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(stockTable).toHaveCount(0);
    await stockTableToggle.focus();
    await page.keyboard.press('Enter');
    await expect(stockFigure.getByRole('button', { name: /Hide data table/ })).toHaveAttribute('aria-expanded', 'true');
    await expect(stockTable).toBeVisible();
    await expect(stockTable.locator('thead th[scope="col"]')).toHaveCount(8);
    await expect(stockTable.locator('tbody tr').first()).toBeVisible();
    await page.keyboard.press('Space');
    await expect(stockTable).toHaveCount(0);

    // 2. Compare page (/compare)
    await page.goto('/compare');
    await expect(page.getByText('Side-by-Side Value Equity Comparison')).toBeVisible();
    const compareFigure = page.locator('figure[role="region"]').first();
    await expect(compareFigure).toBeVisible();
    await expect(compareFigure.locator('figcaption')).toContainText(/trading days/);
    await expect(compareFigure.locator('a#tv-attr-logo')).toBeVisible();
    await expect(compareFigure.locator('[role="img"]')).toHaveCount(0);

    // Range toggle buttons expose accurate aria-pressed state via keyboard.
    const range1M = compareFigure.getByRole('button', { name: '1M', exact: true });
    const range6M = compareFigure.getByRole('button', { name: '6M', exact: true });
    await expect(range6M).toHaveAttribute('aria-pressed', 'true');
    await expect(range1M).toHaveAttribute('aria-pressed', 'false');
    await range1M.focus();
    await page.keyboard.press('Enter');
    await expect(range1M).toHaveAttribute('aria-pressed', 'true');
    await expect(range6M).toHaveAttribute('aria-pressed', 'false');

    // Collapsible comparison data table opens via keyboard and shows date + per-ticker return columns.
    const compareTableToggle = compareFigure.getByRole('button', { name: /View data table/ });
    const compareTable = compareFigure.getByRole('table', { name: /Date-aligned cumulative return comparison table/ });
    await expect(compareTableToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(compareTable).toHaveCount(0);
    await compareTableToggle.focus();
    await page.keyboard.press('Enter');
    await expect(compareTable).toBeVisible();
    expect(await compareTable.locator('thead th[scope="col"]').count()).toBeGreaterThanOrEqual(3);
    await expect(compareTable.locator('tbody tr').first()).toBeVisible();
  });

  test('AI provenance popover supports aria-controls, Escape/Close/Tab/outside-click dismissal, focus restoration, and 24px targets', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Global Developed Value Universe Map')).toBeVisible();

    const trigger = page.getByRole('button', { name: /AI-Generated/ }).first();
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    const panelId = await trigger.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();

    // Open popover and verify aria-controls links to the rendered panel
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const panel = page.locator(`[id="${panelId}"]`);
    await expect(panel).toBeVisible();

    // Verify 24px minimum target sizes for Close button and Primary Sources links
    const closeButton = panel.getByRole('button', { name: 'Close' });
    await expect(closeButton).toBeVisible();
    const closeBox = await closeButton.boundingBox();
    expect(closeBox).not.toBeNull();
    expect(closeBox!.width).toBeGreaterThanOrEqual(24);
    expect(closeBox!.height).toBeGreaterThanOrEqual(24);

    const sourceLinks = panel.locator('ul a');
    const sourceLinkCount = await sourceLinks.count();
    expect(sourceLinkCount).toBeGreaterThan(0);
    const linkBoxes = [];
    for (let i = 0; i < sourceLinkCount; i++) {
      const box = await sourceLinks.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(24);
      expect(box!.height).toBeGreaterThanOrEqual(24);
      linkBoxes.push(box!);
    }
    for (let i = 1; i < linkBoxes.length; i++) {
      const prevCenterY = linkBoxes[i - 1].y + linkBoxes[i - 1].height / 2;
      const currCenterY = linkBoxes[i].y + linkBoxes[i].height / 2;
      expect(currCenterY - prevCenterY).toBeGreaterThanOrEqual(24);
    }

    // 1. Escape dismissal restores focus to trigger even when focus is inside the panel
    await closeButton.focus();
    await expect(closeButton).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();

    // 2. Close button dismissal restores focus to trigger
    await trigger.click();
    await expect(panel).toBeVisible();
    await closeButton.click();
    await expect(panel).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();

    // 3. Tab focus-out dismissal closes the panel without hijacking focus back to trigger
    await trigger.click();
    await expect(panel).toBeVisible();
    const lastFocusableInPanel = sourceLinks.nth(sourceLinkCount - 1);
    await lastFocusableInPanel.focus();
    await expect(lastFocusableInPanel).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(panel).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).not.toBeFocused();

    // 4. Outside-click dismissal closes the panel without hijacking focus back to trigger
    await trigger.click();
    await expect(panel).toBeVisible();
    await page.getByText('Global Developed Value Universe Map').click();
    await expect(panel).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).not.toBeFocused();
  });

  test('meets WCAG 2.2 AA target-size, color-contrast, and 320px reflow on Pulse in light and dark themes', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Global Developed Value Universe Map')).toBeVisible();
    await expect(page.locator('a[href="/etfs/IWVL"]').first()).toBeVisible();
    await expect(page.getByText('ECB FX Reference Rates (Base USD)')).toBeVisible();

    // Settle CSS transitions/animations so axe samples final colors instead of mid-transition blends.
    await page.addStyleTag({
      content: '*, *::before, *::after { transition-duration: 0s !important; animation-duration: 0s !important; }',
    });

    for (const theme of ['light', 'dark'] as const) {
      if (theme === 'dark') {
        await page.getByRole('button', { name: 'Switch to dark theme' }).click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      }

      for (const metricLabel of ['1D %', 'Fwd P/E', 'F-Score'] as const) {
        await page.getByRole('button', { name: metricLabel, exact: true }).click();
        const axeResults = await new AxeBuilder({ page })
          .withRules(['target-size', 'color-contrast'])
          .analyze();
        expect(
          axeResults.violations,
          `Unexpected WCAG violations in ${theme} theme (${metricLabel}): ${JSON.stringify(axeResults.violations, null, 2)}`,
        ).toEqual([]);
      }
    }

    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/');
    await expect(page.getByText('Global Developed Value Universe Map')).toBeVisible();
    await expect(page.getByText('ECB FX Reference Rates (Base USD)')).toBeVisible();
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth, `Pulse overflows 320px viewport (scrollWidth=${scrollWidth}px)`).toBeLessThanOrEqual(320);
  });

  test('exposes visible-label accessible names, unique aria-describedby targets, and 320px mobile search label', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/');
    await expect(page.getByText('Global Developed Value Universe Map')).toBeVisible();

    const searchBtn = page.getByRole('button', { name: /Search…/ });
    await expect(searchBtn).toBeVisible();
    await expect(searchBtn).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
    await expect(searchBtn).toHaveAccessibleDescription('Open quick equity and ETF search dialog (Ctrl+K)');

    // Below `sm` the locale toggle lives in the mobile navigation drawer footer.
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    const drawer = page.locator('dialog.vp-mobile-nav-drawer');
    await expect(drawer).toBeVisible();
    const localeBtn = drawer.getByRole('button', { name: /Toggle UI language between English and Korean/ });
    await expect(localeBtn).toBeVisible();
    await expect(localeBtn).toContainText('EN');
    const localeBox = await localeBtn.boundingBox();
    expect(localeBox).not.toBeNull();
    expect(localeBox!.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();

    const aiBadges = page.getByRole('button', { name: /AI-Generated/ });
    const badgeCount = await aiBadges.count();
    expect(badgeCount).toBeGreaterThan(0);

    const describedByIds = new Set<string>();
    for (let i = 0; i < badgeCount; i++) {
      const badge = aiBadges.nth(i);
      const descId = await badge.getAttribute('aria-describedby');
      expect(descId).toBeTruthy();
      expect(describedByIds.has(descId!)).toBe(false);
      describedByIds.add(descId!);
      await expect(badge).toHaveAccessibleDescription('View AI provenance details and EU AI Act Art. 50 disclosure');
    }
  });

  test('exposes accessible filter groups, sortable column headers, watchlist toggle states, and polite live regions on /screener', async ({ page }) => {
    await page.goto('/screener');
    await expect(page.getByRole('heading', { name: 'Multi-Exchange Developed Value Screener' })).toBeVisible();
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
