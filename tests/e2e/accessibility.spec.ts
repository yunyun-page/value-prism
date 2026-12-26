import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('WCAG 2.2 Accessible Widgets & Keyboard Navigation', () => {
  test('Stock Workbench tabs support roving tabIndex, Arrow/Home/End keys, and exchange group exposes aria-pressed', async ({ page }) => {
    await page.goto('/stocks/BBG001S5V8V9');
    await expect(page.getByRole('heading', { name: 'Shell plc' })).toBeVisible();

    // 1. StockDetailTabs ARIA roles & keyboard navigation
    const tablist = page.getByRole('tablist', { name: 'Security detail sections' });
    await expect(tablist).toBeVisible();

    const tabs = tablist.getByRole('tab');
    await expect(tabs).toHaveCount(3);

    const newsTab = tabs.nth(0);
    const filingsTab = tabs.nth(1);
    const etfsTab = tabs.nth(2);

    await expect(newsTab).toHaveAttribute('aria-selected', 'true');
    await expect(newsTab).toHaveAttribute('tabindex', '0');
    await expect(filingsTab).toHaveAttribute('aria-selected', 'false');
    await expect(filingsTab).toHaveAttribute('tabindex', '-1');
    await expect(etfsTab).toHaveAttribute('aria-selected', 'false');
    await expect(etfsTab).toHaveAttribute('tabindex', '-1');

    const newsPanelId = await newsTab.getAttribute('aria-controls');
    expect(newsPanelId).toBeTruthy();
    const activePanel = page.locator(`[id="${newsPanelId}"]`);
    await expect(activePanel).toHaveAttribute('role', 'tabpanel');
    await expect(activePanel).toBeVisible();

    // Keyboard navigation: ArrowRight -> Filings, End -> ETFs, ArrowLeft -> Filings, Home -> News
    await newsTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(filingsTab).toBeFocused();
    await expect(filingsTab).toHaveAttribute('aria-selected', 'true');
    await expect(filingsTab).toHaveAttribute('tabindex', '0');
    await expect(newsTab).toHaveAttribute('tabindex', '-1');

    await page.keyboard.press('End');
    await expect(etfsTab).toBeFocused();
    await expect(etfsTab).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('ArrowLeft');
    await expect(filingsTab).toBeFocused();
    await expect(filingsTab).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('Home');
    await expect(newsTab).toBeFocused();
    await expect(newsTab).toHaveAttribute('aria-selected', 'true');

    // 2. StockHeader exchange listing group & aria-pressed
    const venuesGroup = page.getByRole('group', { name: /Venues/i });
    await expect(venuesGroup).toBeVisible();
    const venueButtons = venuesGroup.getByRole('button');
    const venueCount = await venueButtons.count();
    expect(venueCount).toBeGreaterThanOrEqual(1);
    await expect(venueButtons.first()).toHaveAttribute('aria-pressed', 'true');

    if (venueCount > 1) {
      await venueButtons.nth(1).click();
      await expect(venueButtons.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(venueButtons.first()).toHaveAttribute('aria-pressed', 'false');
    }

    // 3. Axe-core scan on Stock Workbench
    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag22a'])
      .analyze();
    expect(axeResults.violations, JSON.stringify(axeResults.violations, null, 2)).toEqual([]);
  });

  test('Compare picker combobox has persistent label, ARIA listbox roles, and Arrow/Enter/Escape keyboard operation', async ({ page }) => {
    await page.goto('/compare');
    await expect(page.getByText('Side-by-Side Value Equity Comparison')).toBeVisible();

    const combobox = page.getByRole('combobox', { name: 'Add equity to compare' });
    await expect(combobox).toBeVisible();
    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
    await expect(combobox).toHaveAttribute('aria-autocomplete', 'list');

    const listboxId = await combobox.getAttribute('aria-controls');
    expect(listboxId).toBeTruthy();

    await combobox.fill('bank');
    const listbox = page.locator(`[id="${listboxId}"]`);
    await expect(listbox).toBeVisible();
    await expect(combobox).toHaveAttribute('aria-expanded', 'true');

    const options = listbox.getByRole('option');
    await expect(options.first()).toBeVisible();
    const firstOptionText = (await options.first().textContent()) ?? '';

    // ArrowDown highlights first option via aria-activedescendant while keeping focus in input
    await combobox.press('ArrowDown');
    await expect(combobox).toBeFocused();
    const firstOptionId = await options.first().getAttribute('id');
    expect(firstOptionId).toBeTruthy();
    await expect(combobox).toHaveAttribute('aria-activedescendant', firstOptionId!);
    await expect(options.first()).toHaveAttribute('aria-selected', 'true');

    // If multiple options exist, verify ArrowDown then ArrowUp returns to option 0
    if ((await options.count()) > 1) {
      await combobox.press('ArrowDown');
      const secondOptionId = await options.nth(1).getAttribute('id');
      await expect(combobox).toHaveAttribute('aria-activedescendant', secondOptionId!);
      await combobox.press('ArrowUp');
      await expect(combobox).toHaveAttribute('aria-activedescendant', firstOptionId!);
    }

    // Escape dismisses the listbox without leaving the input
    await combobox.press('Escape');
    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
    await expect(listbox).toBeHidden();

    // ArrowDown reopens and Enter adds the selected equity
    await combobox.press('ArrowDown');
    await expect(listbox).toBeVisible();
    await combobox.press('Enter');
    await expect(combobox).toHaveCount(0); // 4 equities reached (3 defaults + 1 added)
    expect(firstOptionText.trim().length).toBeGreaterThan(0);

    // Axe-core scan on Compare page
    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag22a'])
      .analyze();
    expect(axeResults.violations, JSON.stringify(axeResults.violations, null, 2)).toEqual([]);
  });

  test('OverlapMatrix pair buttons expose aria-pressed and descriptive labels, and EtfSwitcherHeader exposes nav landmark and aria-current', async ({ page }) => {
    await page.goto('/etfs');
    await expect(page.getByText('7×7 Anchor ETF Pairwise Overlap Matrix')).toBeVisible();

    const pairBtn = page.getByRole('button', { name: /IWVL and XDEV, Weight Overlap:/i });
    await expect(pairBtn).toBeVisible();
    await pairBtn.click();
    await expect(pairBtn).toHaveAttribute('aria-pressed', 'true');

    const otherPairBtn = page.getByRole('button', { name: /EFV and VLUE, Weight Overlap:/i });
    await expect(otherPairBtn).toHaveAttribute('aria-pressed', 'false');
    await otherPairBtn.click();
    await expect(otherPairBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(pairBtn).toHaveAttribute('aria-pressed', 'false');

    const etfsAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag22a'])
      .analyze();
    expect(etfsAxe.violations, JSON.stringify(etfsAxe.violations, null, 2)).toEqual([]);

    // ETF Detail switcher nav landmark & aria-current="page"
    await page.goto('/etfs/IWVL');
    await expect(page.getByText('GICS Sector Allocation (Indexed Constituents)')).toBeVisible();

    const switcherNav = page.getByRole('navigation', { name: 'Anchor ETF switcher' });
    await expect(switcherNav).toBeVisible();
    await expect(switcherNav.getByRole('link', { name: 'IWVL' })).toHaveAttribute('aria-current', 'page');
    await expect(switcherNav.getByRole('link', { name: 'XDEV' })).not.toHaveAttribute('aria-current', 'page');

    const etfDetailAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag22a'])
      .analyze();
    expect(etfDetailAxe.violations, JSON.stringify(etfDetailAxe.violations, null, 2)).toEqual([]);
  });

  test('WireFilters pairs all three controls with explicit visible labels, meets 24px target size, and reflows at 320px without overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/wire');

    const queryInput = page.getByLabel('Filter wire by ticker, company, or filing code');
    const catalystSelect = page.getByLabel('Catalyst type');
    const regimeSelect = page.getByLabel('Filing regime');

    await expect(queryInput).toBeVisible();
    await expect(catalystSelect).toBeVisible();
    await expect(regimeSelect).toBeVisible();

    const controls = [queryInput, catalystSelect, regimeSelect];
    for (const control of controls) {
      const meta = await control.evaluate((el) => {
        const formControl = el as HTMLInputElement | HTMLSelectElement;
        const rect = formControl.getBoundingClientRect();
        return {
          labelsCount: formControl.labels?.length ?? 0,
          hasAriaLabel: formControl.hasAttribute('aria-label'),
          height: rect.height,
        };
      });
      expect(meta.labelsCount).toBe(1);
      expect(meta.hasAriaLabel).toBe(false);
      expect(meta.height).toBeGreaterThanOrEqual(24);
    }

    // Clicking the visible label focuses the associated input
    await page.locator('label', { hasText: 'Filter wire by ticker, company, or filing code' }).click();
    await expect(queryInput).toBeFocused();

    // Axe-core WCAG 2.2 Level A scan on /wire
    const wireAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag22a'])
      .analyze();
    expect(wireAxe.violations, JSON.stringify(wireAxe.violations, null, 2)).toEqual([]);

    // Narrow 320px viewport reflow check (WCAG 1.4.10 Reflow & 2.5.8 Target Size)
    await page.setViewportSize({ width: 320, height: 800 });
    await expect(queryInput).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

    for (const control of controls) {
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(24);
    }
  });

  test('PortfolioXRayCard sliders expose localized aria-valuetext matching normalized weights and preserve step=1 preset values', async ({ page }) => {
    await page.goto('/etfs');
    await expect(page.getByText('7×7 Anchor ETF Pairwise Overlap Matrix')).toBeVisible();

    const tickers = ['IWVL', 'XDEV', 'EFV', 'VLUE', 'VTV', 'DFIV', 'AVDV'] as const;
    const sliderEn = (ticker: string) => page.getByRole('slider', { name: `${ticker} allocation weight` });

    // 1. Default Global Core (IWVL 60 / AVDV 40, totalRaw = 100)
    await expect(sliderEn('IWVL')).toBeVisible();
    for (const ticker of tickers) {
      await expect(sliderEn(ticker)).toHaveAttribute('step', '1');
    }
    await expect(sliderEn('IWVL')).toHaveValue('60');
    await expect(sliderEn('IWVL')).toHaveAttribute('aria-valuetext', '60% portfolio weight');
    await expect(sliderEn('AVDV')).toHaveValue('40');
    await expect(sliderEn('AVDV')).toHaveAttribute('aria-valuetext', '40% portfolio weight');
    for (const ticker of ['XDEV', 'EFV', 'VLUE', 'VTV', 'DFIV']) {
      await expect(sliderEn(ticker)).toHaveValue('0');
      await expect(sliderEn(ticker)).toHaveAttribute('aria-valuetext', '0% portfolio weight');
    }

    // 2. VTV=40 (totalRaw = 140 -> IWVL 43%, AVDV 29%, VTV 29%)
    await sliderEn('VTV').fill('40');
    await expect(sliderEn('VTV')).toHaveValue('40');
    await expect(sliderEn('IWVL')).toHaveAttribute('aria-valuetext', '43% portfolio weight');
    await expect(sliderEn('AVDV')).toHaveAttribute('aria-valuetext', '29% portfolio weight');
    await expect(sliderEn('VTV')).toHaveAttribute('aria-valuetext', '29% portfolio weight');

    // 3. EFV=60 (totalRaw = 200 -> IWVL 30%, EFV 30%, AVDV 20%, VTV 20%)
    await sliderEn('EFV').fill('60');
    await expect(sliderEn('EFV')).toHaveValue('60');
    await expect(sliderEn('IWVL')).toHaveAttribute('aria-valuetext', '30% portfolio weight');
    await expect(sliderEn('EFV')).toHaveAttribute('aria-valuetext', '30% portfolio weight');
    await expect(sliderEn('VTV')).toHaveAttribute('aria-valuetext', '20% portfolio weight');
    await expect(sliderEn('AVDV')).toHaveAttribute('aria-valuetext', '20% portfolio weight');

    // 4. Equal 7-ETF preset preserves exact 14 and 15 DOM values without snapping to multiples of 5
    await page.getByRole('button', { name: 'Equal 7-ETF' }).click();
    const equalExpected: Record<string, string> = {
      IWVL: '14',
      XDEV: '14',
      EFV: '14',
      VLUE: '15',
      VTV: '15',
      DFIV: '14',
      AVDV: '14',
    };
    for (const [ticker, expected] of Object.entries(equalExpected)) {
      await expect(sliderEn(ticker)).toHaveValue(expected);
      await expect(sliderEn(ticker)).toHaveAttribute('aria-valuetext', `${expected}% portfolio weight`);
    }

    // 5. All-zero weights cleanly announce 0% without division by zero
    for (const ticker of tickers) {
      await sliderEn(ticker).fill('0');
    }
    for (const ticker of tickers) {
      await expect(sliderEn(ticker)).toHaveValue('0');
      await expect(sliderEn(ticker)).toHaveAttribute('aria-valuetext', '0% portfolio weight');
    }

    // 6. Korean locale switches labels and aria-valuetext to Korean
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    const sliderKo = (ticker: string) => page.getByRole('slider', { name: `${ticker} 편입 비중` });
    for (const ticker of tickers) {
      await expect(sliderKo(ticker)).toHaveValue('0');
      await expect(sliderKo(ticker)).toHaveAttribute('aria-valuetext', '포트폴리오 비중 0%');
    }

    await page.getByRole('button', { name: '7대 ETF 균등 배분' }).click();
    for (const [ticker, expected] of Object.entries(equalExpected)) {
      await expect(sliderKo(ticker)).toHaveValue(expected);
      await expect(sliderKo(ticker)).toHaveAttribute('aria-valuetext', `포트폴리오 비중 ${expected}%`);
    }
  });

  test('Sync Status page provides keyboard-accessible Pause/Resume auto-refresh control with zero background ticks while paused', async ({ page }) => {
    await page.addInitScript(() => {
      const refresh60s = new Set<number>();
      const tick30s = new Set<number>();
      const origSetInterval = window.setInterval.bind(window);
      const origClearInterval = window.clearInterval.bind(window);

      (window as unknown as Record<string, unknown>).__syncIntervalDebug = {
        getCounts: () => ({ refresh60s: refresh60s.size, tick30s: tick30s.size }),
      };

      window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        const id = origSetInterval(handler, timeout, ...args);
        if (timeout === 60_000) refresh60s.add(id);
        if (timeout === 30_000) tick30s.add(id);
        return id;
      }) as typeof window.setInterval;

      window.clearInterval = ((id?: number) => {
        if (typeof id === 'number') {
          refresh60s.delete(id);
          tick30s.delete(id);
        }
        return origClearInterval(id);
      }) as typeof window.clearInterval;
    });

    let syncHealthRequests = 0;
    await page.route('**/api/sync/health', async (route) => {
      syncHealthRequests += 1;
      await route.continue();
    });

    await page.goto('/sync');
    await expect(page.getByRole('heading', { name: 'API Sync & Health Status' })).toBeVisible();
    // Dev server runs under React StrictMode, which mounts effects twice: the first
    // request is aborted on simulated unmount and the second settles. Treat the settled
    // count as the baseline so the pause/resume assertions track only new requests.
    expect(syncHealthRequests).toBeGreaterThanOrEqual(1);
    expect(syncHealthRequests).toBeLessThanOrEqual(2);
    const initialRequests = syncHealthRequests;

    const pauseBtn = page.getByRole('button', { name: 'Pause auto-refresh' });
    await expect(pauseBtn).toBeVisible();
    await expect(pauseBtn).not.toHaveAttribute('aria-pressed');
    await expect(page.getByText('Auto-refresh: 60s')).toBeVisible();

    // Polite live region stays mounted and empty on initial load
    const liveStatus = page.locator('main [role="status"][aria-live="polite"]:not(#route-announcer)');
    await expect(liveStatus).toHaveCount(1);
    await expect(liveStatus).toHaveText('');

    const beforePause = await page.evaluate(
      () =>
        (
          window as unknown as { __syncIntervalDebug: { getCounts: () => { refresh60s: number; tick30s: number } } }
        ).__syncIntervalDebug.getCounts(),
    );
    expect(beforePause.refresh60s).toBe(1);
    expect(beforePause.tick30s).toBeGreaterThanOrEqual(1);

    // Activate pause via keyboard (Enter)
    await pauseBtn.focus();
    await page.keyboard.press('Enter');

    const resumeBtn = page.getByRole('button', { name: 'Resume auto-refresh' });
    await expect(resumeBtn).toBeVisible();
    await expect(resumeBtn).not.toHaveAttribute('aria-pressed');
    await expect(page.getByText('Auto-refresh paused', { exact: true })).toBeVisible();
    await expect(liveStatus).toHaveText('Auto-refresh paused. Use Refresh for manual updates.');

    // Preference persisted and both sync intervals cleared immediately
    const pausedMetrics = await page.evaluate(() => ({
      stored: localStorage.getItem('value-prism-sync-auto-refresh-paused'),
      counts: (
        window as unknown as { __syncIntervalDebug: { getCounts: () => { refresh60s: number; tick30s: number } } }
      ).__syncIntervalDebug.getCounts(),
    }));
    expect(pausedMetrics.stored).toBe('true');
    expect(pausedMetrics.counts.refresh60s).toBe(0);
    expect(pausedMetrics.counts.tick30s).toBe(beforePause.tick30s - 1);

    // Manual Refresh still works while paused and does not mark the full page aria-busy
    const refreshBtn = page.getByRole('button', { name: /^Refresh$/ });
    const manualRefreshResponse = page.waitForResponse('**/api/sync/health');
    await refreshBtn.click();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await manualRefreshResponse;
    await expect(refreshBtn).toBeEnabled();
    expect(syncHealthRequests).toBe(initialRequests + 1);

    // Resume via keyboard (Space)
    await resumeBtn.focus();
    await page.keyboard.press('Space');

    await expect(page.getByRole('button', { name: 'Pause auto-refresh' })).toBeVisible();
    await expect(page.getByText('Auto-refresh: 60s')).toBeVisible();
    await expect(liveStatus).toHaveText('Auto-refresh resumed every 60 seconds.');
    await expect.poll(() => syncHealthRequests).toBe(initialRequests + 2);

    const afterResume = await page.evaluate(
      () =>
        (
          window as unknown as { __syncIntervalDebug: { getCounts: () => { refresh60s: number; tick30s: number } } }
        ).__syncIntervalDebug.getCounts(),
    );
    expect(afterResume.refresh60s).toBe(1);
    expect(afterResume.tick30s).toBe(beforePause.tick30s);

    // Axe-core scan on /sync
    const syncAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag22a'])
      .analyze();
    expect(syncAxe.violations, JSON.stringify(syncAxe.violations, null, 2)).toEqual([]);
  });
});

test.describe('Dynamic sticky scroll-padding & WCAG 2.2 Focus Not Obscured', () => {
  const routes = [
    { path: '/', readySelector: 'main a, main button' },
    { path: '/screener', readySelector: 'table tbody input[type="checkbox"]' },
    { path: '/stocks/BBG001S5V8V9', readySelector: 'h1' },
    { path: '/wire', readySelector: 'main a, main button' },
    { path: '/etfs', readySelector: 'main button' },
  ] as const;

  test('GlobalHeader dynamically drives scroll-padding-top and prevents Shift+Tab occlusion on desktop and mobile', async ({ page }) => {
    // 1. Desktop viewport (1280x800)
    await page.setViewportSize({ width: 1280, height: 800 });

    for (const route of routes) {
      await page.goto(route.path);
      await expect(page.locator(route.readySelector).first()).toBeVisible();

      const topMetrics = await page.evaluate(() => {
        const htmlStyle = getComputedStyle(document.documentElement);
        const header = document.querySelector('header');
        return {
          scrollPaddingTop: Number.parseFloat(htmlStyle.scrollPaddingTop),
          headerHeight: header ? header.getBoundingClientRect().height : 0,
        };
      });
      expect(topMetrics.headerHeight).toBeGreaterThanOrEqual(64);
      expect(topMetrics.scrollPaddingTop).toBeGreaterThanOrEqual(76);
      expect(topMetrics.scrollPaddingTop).toBeGreaterThanOrEqual(Math.ceil(topMetrics.headerHeight) + 12);

      // Scroll to bottom and focus footer link, then Shift+Tab upward through <main>
      await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const footerLink = document.querySelector<HTMLElement>('footer a');
        footerLink?.focus();
      });

      const occludedControls: Array<{ tag: string; text: string; top: number; headerBottom: number }> = [];
      for (let step = 0; step < 30; step++) {
        await page.keyboard.press('Shift+Tab');
        const info = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          const header = document.querySelector('header');
          const main = document.querySelector('main');
          if (!el || !header || !main) return { inHeader: false, inMain: false, occluded: false };
          if (header.contains(el)) return { inHeader: true, inMain: false, occluded: false };
          if (!main.contains(el)) return { inHeader: false, inMain: false, occluded: false };
          const rect = el.getBoundingClientRect();
          const headerRect = header.getBoundingClientRect();
          if (rect.width <= 1 || rect.height <= 1) {
            return { inHeader: false, inMain: true, occluded: false };
          }
          return {
            inHeader: false,
            inMain: true,
            occluded: rect.top < headerRect.bottom - 0.5,
            tag: el.tagName,
            text: (el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 40),
            top: Math.round(rect.top * 10) / 10,
            headerBottom: Math.round(headerRect.bottom * 10) / 10,
          };
        });
        if (info.inHeader) break;
        if (info.occluded) {
          occludedControls.push({
            tag: info.tag ?? '',
            text: info.text ?? '',
            top: info.top ?? 0,
            headerBottom: info.headerBottom ?? 0,
          });
        }
      }
      expect(
        occludedControls,
        `Desktop Shift+Tab occluded controls on ${route.path}: ${JSON.stringify(occludedControls)}`,
      ).toEqual([]);
    }

    // 2. Mobile viewport (375x812): single header row + off-canvas nav drawer
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/screener');
    await expect(page.locator('table tbody input[type="checkbox"]').first()).toBeVisible();

    const mobileMetrics = await page.evaluate(() => {
      const htmlStyle = getComputedStyle(document.documentElement);
      const header = document.querySelector('header');
      return {
        scrollPaddingTop: Number.parseFloat(htmlStyle.scrollPaddingTop),
        headerHeight: header ? header.getBoundingClientRect().height : 0,
      };
    });
    expect(mobileMetrics.headerHeight).toBeGreaterThanOrEqual(64);
    expect(mobileMetrics.scrollPaddingTop).toBeGreaterThanOrEqual(76);
    expect(mobileMetrics.scrollPaddingTop).toBeGreaterThanOrEqual(Math.ceil(mobileMetrics.headerHeight) + 12);

    // Mobile navigation opens as an accessible drawer with 44px targets and closes on navigation
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    const drawer = page.locator('dialog.vp-mobile-nav-drawer');
    await expect(drawer).toBeVisible();
    const wireLink = drawer.getByRole('link', { name: 'Wire' });
    await expect(wireLink).toBeVisible();
    const wireBox = await wireLink.boundingBox();
    expect(wireBox).not.toBeNull();
    expect(wireBox!.height).toBeGreaterThanOrEqual(44);
    await wireLink.click();
    await expect(drawer).not.toBeVisible();
    await expect(page).toHaveURL(/\/wire$/);
    await page.goto('/screener');
    await expect(page.locator('table tbody input[type="checkbox"]').first()).toBeVisible();

    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const footerLink = document.querySelector<HTMLElement>('footer a');
      footerLink?.focus();
    });
    const mobileOccluded: Array<{ tag: string; top: number; headerBottom: number }> = [];
    for (let step = 0; step < 25; step++) {
      await page.keyboard.press('Shift+Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        const header = document.querySelector('header');
        const main = document.querySelector('main');
        if (!el || !header || !main) return { inHeader: false, occluded: false };
        if (header.contains(el)) return { inHeader: true, occluded: false };
        if (!main.contains(el)) return { inHeader: false, occluded: false };
        const rect = el.getBoundingClientRect();
        const headerRect = header.getBoundingClientRect();
        if (rect.width <= 1 || rect.height <= 1) return { inHeader: false, occluded: false };
        return {
          inHeader: false,
          occluded: rect.top < headerRect.bottom - 0.5,
          tag: el.tagName,
          top: Math.round(rect.top * 10) / 10,
          headerBottom: Math.round(headerRect.bottom * 10) / 10,
        };
      });
      if (info.inHeader) break;
      if (info.occluded) {
        mobileOccluded.push({ tag: info.tag ?? '', top: info.top ?? 0, headerBottom: info.headerBottom ?? 0 });
      }
    }
    expect(mobileOccluded, `Mobile Shift+Tab occluded controls: ${JSON.stringify(mobileOccluded)}`).toEqual([]);
  });

  test('ScreenerCompareBar dynamically drives scroll-padding-bottom, prevents forward Tab occlusion, and resets on Clear or route leave', async ({ page }) => {
    const verifyCompareBarAtViewport = async (
      viewport: { width: number; height: number },
      rootFontSizePx?: number,
    ) => {
      await page.setViewportSize(viewport);
      await page.goto('/screener');
      const checkboxes = page.locator('table tbody input[type="checkbox"]');
      await expect(checkboxes.first()).toBeVisible();

      if (rootFontSizePx) {
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}px`;
        }, rootFontSizePx);
      }

      // Initially 0px when no equities are selected
      const initialBottom = await page.evaluate(() =>
        Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom),
      );
      expect(initialBottom).toBe(0);

      // Select two equities to activate the compare bar with both Clear and Compare Selected buttons
      await checkboxes.nth(0).check();
      await checkboxes.nth(1).check();

      const clearBtn = page.getByRole('button', { name: 'Clear' });
      await expect(clearBtn).toBeVisible();

      const activeMetrics = await page.evaluate(() => {
        const htmlStyle = getComputedStyle(document.documentElement);
        const clear = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Clear');
        const bar = clear?.closest<HTMLElement>('.sticky');
        const barHeight = bar ? bar.getBoundingClientRect().height : 0;
        const barBottomGap = bar ? Number.parseFloat(getComputedStyle(bar).bottom) || 0 : 0;
        return {
          scrollPaddingBottom: Number.parseFloat(htmlStyle.scrollPaddingBottom),
          barHeight,
          barBottomGap,
        };
      });

      expect(activeMetrics.barHeight).toBeGreaterThan(0);
      expect(activeMetrics.barBottomGap).toBeGreaterThan(0);
      expect(activeMetrics.scrollPaddingBottom).toBeGreaterThanOrEqual(
        Math.ceil(activeMetrics.barHeight + activeMetrics.barBottomGap + 12),
      );

      // Forward Tab through ScreenerTable controls and assert none are obscured behind ScreenerCompareBar
      await checkboxes.nth(0).focus();
      const occludedTableControls: Array<{ tag: string; text: string; bottom: number; barTop: number }> = [];

      for (let step = 0; step < 30; step++) {
        await page.keyboard.press('Tab');
        const info = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          const table = document.querySelector('table');
          const clear = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Clear');
          const bar = clear?.closest<HTMLElement>('.sticky');
          if (!el || !table || !bar) return { inTable: false, occluded: false };
          if (!table.contains(el) || bar.contains(el)) return { inTable: false, occluded: false };

          const elRect = el.getBoundingClientRect();
          const barRect = bar.getBoundingClientRect();
          if (elRect.width <= 1 || elRect.height <= 1) return { inTable: true, occluded: false };

          // Check whether the control overlaps the sticky bar's vertical band
          const overlapsBar = elRect.bottom > barRect.top + 0.5 && elRect.top < barRect.bottom;
          return {
            inTable: true,
            occluded: overlapsBar,
            tag: el.tagName,
            text: (el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 40),
            bottom: Math.round(elRect.bottom * 10) / 10,
            barTop: Math.round(barRect.top * 10) / 10,
          };
        });

        if (!info.inTable) break;
        if (info.occluded) {
          occludedTableControls.push({
            tag: info.tag ?? '',
            text: info.text ?? '',
            bottom: info.bottom ?? 0,
            barTop: info.barTop ?? 0,
          });
        }
      }

      expect(
        occludedTableControls,
        `Forward Tab occluded controls at ${viewport.width}x${viewport.height} (font=${rootFontSizePx ?? 15}px): ${JSON.stringify(occludedTableControls)}`,
      ).toEqual([]);

      // Clicking Clear resets --vp-scroll-padding-bottom to 0px
      await clearBtn.click();
      await expect(clearBtn).toBeHidden();
      const afterClear = await page.evaluate(() => ({
        varValue: getComputedStyle(document.documentElement).getPropertyValue('--vp-scroll-padding-bottom').trim(),
        scrollPaddingBottom: Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom),
      }));
      expect(afterClear.varValue).toBe('0px');
      expect(afterClear.scrollPaddingBottom).toBe(0);
    };

    // Desktop 1280x800
    await verifyCompareBarAtViewport({ width: 1280, height: 800 });
    // Mobile 375x812
    await verifyCompareBarAtViewport({ width: 375, height: 812 });
    // Desktop 200% text zoom (30px root font size)
    await verifyCompareBarAtViewport({ width: 1280, height: 800 }, 30);

    // Navigating away from /screener while equities are selected resets --vp-scroll-padding-bottom to 0px
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/screener');
    const firstCheckbox = page.locator('table tbody input[type="checkbox"]').first();
    await expect(firstCheckbox).toBeVisible();
    await firstCheckbox.check();
    await expect(page.getByRole('button', { name: 'Clear' })).toBeVisible();

    await page.getByRole('navigation', { name: 'Main navigation' }).first().getByRole('link', { name: /ETFs/i }).click();
    await expect(page).toHaveURL(/\/etfs$/);
    await expect(page.getByText('7×7 Anchor ETF Pairwise Overlap Matrix')).toBeVisible();

    const afterNavigate = await page.evaluate(() => ({
      varValue: getComputedStyle(document.documentElement).getPropertyValue('--vp-scroll-padding-bottom').trim(),
      scrollPaddingBottom: Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom),
    }));
    expect(afterNavigate.varValue).toBe('0px');
    expect(afterNavigate.scrollPaddingBottom).toBe(0);
  });
});

test.describe('Overflow-aware DataTable scroll regions & ScreenerTable semantics', () => {
  test('Overflowing DataTables expose focusable named scroll regions with inset focus ring and Arrow scrolling on narrow viewports, and omit tabIndex when non-overflowing', async ({ page }) => {
    // 1. Narrow viewport (375x812): ScreenerTable overflows horizontally
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/screener');

    const screenerTable = page.getByRole('table', { name: 'Multi-Exchange Developed Value Screener' });
    await expect(screenerTable).toBeVisible();
    // Wait for the first data row: the table shell renders before /api/screener resolves.
    await expect(screenerTable.locator('tbody th[scope="row"]').first()).toBeVisible();

    // Verify ScreenerTable renders sr-only caption and <th scope="row"> row headers
    const screenerSemantics = await screenerTable.evaluate((table) => {
      const caption = table.querySelector('caption');
      const colHeaders = table.querySelectorAll('thead th[scope="col"]');
      const rowHeaders = table.querySelectorAll('tbody th[scope="row"]');
      const wrapper = table.parentElement as HTMLElement | null;
      return {
        captionId: caption?.id ?? '',
        captionText: caption?.textContent?.trim() ?? '',
        captionClass: caption?.className ?? '',
        colHeaderCount: colHeaders.length,
        rowHeaderCount: rowHeaders.length,
        wrapperRole: wrapper?.getAttribute('role'),
        wrapperTabIndex: wrapper?.getAttribute('tabindex'),
        wrapperLabelledBy: wrapper?.getAttribute('aria-labelledby'),
        isOverflowing: wrapper ? wrapper.scrollWidth > wrapper.clientWidth + 1 : false,
      };
    });

    expect(screenerSemantics.captionId).toBeTruthy();
    expect(screenerSemantics.captionText).toBe('Multi-Exchange Developed Value Screener');
    expect(screenerSemantics.captionClass).toContain('sr-only');
    expect(screenerSemantics.colHeaderCount).toBe(10);
    expect(screenerSemantics.rowHeaderCount).toBeGreaterThan(0);
    expect(screenerSemantics.isOverflowing).toBe(true);
    expect(screenerSemantics.wrapperRole).toBe('region');
    expect(screenerSemantics.wrapperTabIndex).toBe('0');
    expect(screenerSemantics.wrapperLabelledBy).toBe(screenerSemantics.captionId);

    // Focus the overflowing scroll region via keyboard Tab from the Next pagination button
    const nextButton = page.getByRole('button', { name: 'Next' });
    await nextButton.focus();
    await page.keyboard.press('Tab');

    const focusMetrics = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return null;
      const style = getComputedStyle(el);
      return {
        role: el.getAttribute('role'),
        tabIndex: el.getAttribute('tabindex'),
        outlineOffset: style.outlineOffset,
        scrollLeftBefore: el.scrollLeft,
      };
    });
    expect(focusMetrics).not.toBeNull();
    expect(focusMetrics?.role).toBe('region');
    expect(focusMetrics?.tabIndex).toBe('0');
    expect(focusMetrics?.outlineOffset).toBe('-2px');

    // Keyboard horizontal scrolling with ArrowRight and ArrowLeft
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () =>
      page.evaluate(() => (document.activeElement as HTMLElement | null)?.scrollLeft ?? 0),
    ).toBeGreaterThan(0);
    const scrollAfterRight = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.scrollLeft ?? 0);

    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () =>
      page.evaluate(() => (document.activeElement as HTMLElement | null)?.scrollLeft ?? 0),
    ).toBeLessThan(scrollAfterRight);

    // Axe-core WCAG 2.2 Level A check on /screener
    const screenerAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag22a'])
      .analyze();
    expect(screenerAxe.violations, JSON.stringify(screenerAxe.violations, null, 2)).toEqual([]);

    // 2. AnchorEtfTable on /etfs: overflowing at 375x812, non-overflowing at 1440x900
    await page.goto('/etfs');
    const etfTable = page.getByRole('table', { name: 'Anchor Global Value ETFs & Rebalancing Tracker' });
    await expect(etfTable).toBeVisible();

    await expect.poll(async () =>
      etfTable.evaluate((table) => {
        const wrapper = table.parentElement as HTMLElement | null;
        return {
          role: wrapper?.getAttribute('role'),
          tabIndex: wrapper?.getAttribute('tabindex'),
          labelledBy: wrapper?.getAttribute('aria-labelledby'),
          overflowing: wrapper ? wrapper.scrollWidth > wrapper.clientWidth + 1 : false,
        };
      }),
    ).toMatchObject({
      role: 'region',
      tabIndex: '0',
      overflowing: true,
    });

    // Resize to wide desktop (1440x900): AnchorEtfTable fits without overflow and omits tabIndex + role="region"
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(async () =>
      etfTable.evaluate((table) => {
        const wrapper = table.parentElement as HTMLElement | null;
        return {
          role: wrapper?.getAttribute('role'),
          tabIndex: wrapper?.getAttribute('tabindex'),
          labelledBy: wrapper?.getAttribute('aria-labelledby'),
          overflowing: wrapper ? wrapper.scrollWidth > wrapper.clientWidth + 1 : false,
        };
      }),
    ).toEqual({
      role: null,
      tabIndex: null,
      labelledBy: null,
      overflowing: false,
    });
  });
});

test.describe('WCAG 2.2 1.4.1 & 1.4.11 Non-Color StatusBadge and ToggleChip Cues', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`CatalystWire, ValuePrismChart SMA toggles, and ValueScorecards expose non-color cues in ${theme} theme`, async ({ page }) => {
      await page.addInitScript((t) => {
        localStorage.setItem('value-prism-theme', t);
      }, theme);

      // 1. Pulse CatalystWire badges have aria-hidden icon + sr-only sentiment label
      await page.goto('/');
      const catalystBadges = page.locator('[data-status-tone]');
      await expect(catalystBadges.first()).toBeVisible();
      const badgeCount = await catalystBadges.count();
      expect(badgeCount).toBeGreaterThan(0);

      for (let i = 0; i < Math.min(badgeCount, 8); i++) {
        const badge = catalystBadges.nth(i);
        await expect(badge.locator('svg[aria-hidden="true"]')).toHaveCount(1);
        const srText = await badge.locator('.sr-only').textContent();
        expect(srText?.trim().length).toBeGreaterThan(0);
      }

      // 2. Stock Workbench SMA 20 & SMA 50 ToggleChips show Check icon, 2px border, and distinct fill
      await page.goto('/stocks/BBG001S5T7X2');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      const sma20 = page.getByRole('button', { name: 'SMA 20' });
      const sma50 = page.getByRole('button', { name: 'SMA 50' });
      await expect(sma20).toBeVisible();
      await expect(sma50).toBeVisible();

      // Default: both SMA 20 and SMA 50 start unpressed
      await expect(sma20).toHaveAttribute('aria-pressed', 'false');
      await expect(sma20.locator('svg')).toHaveCount(0);
      await expect(sma50).toHaveAttribute('aria-pressed', 'false');
      await expect(sma50.locator('svg')).toHaveCount(0);

      // Press SMA 20 ON while SMA 50 remains OFF and verify non-color cues & distinct background fill
      await sma20.click();
      await expect(sma20).toHaveAttribute('aria-pressed', 'true');
      await expect(sma20.locator('svg[aria-hidden="true"]')).toHaveCount(1);

      const sma20ActiveStyles = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('button'));
        const b20 = buttons.find((b) => b.textContent?.trim() === 'SMA 20');
        const b50 = buttons.find((b) => b.textContent?.trim() === 'SMA 50');
        if (!b20 || !b50) return null;
        const s20 = getComputedStyle(b20);
        const s50 = getComputedStyle(b50);
        return {
          bg20: s20.backgroundColor,
          bw20: Number.parseFloat(s20.borderTopWidth),
          bg50: s50.backgroundColor,
          bw50: Number.parseFloat(s50.borderTopWidth),
        };
      });
      expect(sma20ActiveStyles).not.toBeNull();
      expect(sma20ActiveStyles!.bw20).toBeGreaterThanOrEqual(2);
      expect(sma20ActiveStyles!.bw50).toBeLessThan(2);
      // ToggleChip uses `transition-colors`, so the active fill animates from the
      // inactive background; poll until the computed backgrounds settle apart.
      await expect
        .poll(async () => {
          const styles = await page.evaluate(() => {
            const buttons = Array.from(document.querySelectorAll('button'));
            const b20 = buttons.find((b) => b.textContent?.trim() === 'SMA 20');
            const b50 = buttons.find((b) => b.textContent?.trim() === 'SMA 50');
            if (!b20 || !b50) return null;
            return {
              bg20: getComputedStyle(b20).backgroundColor,
              bg50: getComputedStyle(b50).backgroundColor,
            };
          });
          return styles !== null && styles.bg20 !== styles.bg50;
        })
        .toBe(true);

      // Toggle SMA 50 ON and SMA 20 OFF and verify visual & ARIA cues swap
      await sma50.click();
      await expect(sma50).toHaveAttribute('aria-pressed', 'true');
      await expect(sma50.locator('svg[aria-hidden="true"]')).toHaveCount(1);

      await sma20.click();
      await expect(sma20).toHaveAttribute('aria-pressed', 'false');
      await expect(sma20.locator('svg')).toHaveCount(0);

      // 3. ValueScorecards outperforming rows render Star Beat badge with sr-only context
      const scorecardBadges = page.locator('[data-status-tone="positive"]');
      await expect(scorecardBadges.first()).toBeVisible();
      const beatCount = await scorecardBadges.count();
      expect(beatCount).toBeGreaterThan(0);
      await expect(scorecardBadges.first().locator('svg[aria-hidden="true"]')).toHaveCount(1);
      await expect(scorecardBadges.first()).toContainText('Beat');
      await expect(scorecardBadges.first().locator('.sr-only')).toContainText('beats sector median');
    });
  }
});

test.describe('Document Heading Outline & WCAG 2.2 SC 1.3.1', () => {
  interface HeadingEntry {
    level: number;
    text: string;
  }

  async function collectMainHeadings(page: import('@playwright/test').Page): Promise<HeadingEntry[]> {
    return page.evaluate(() =>
      Array.from(document.querySelectorAll('main h1, main h2, main h3, main h4, main h5, main h6')).map((el) => ({
        level: Number(el.tagName.slice(1)),
        text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
      })),
    );
  }

  function assertValidHeadingHierarchy(headings: HeadingEntry[], route: string): void {
    expect(headings.length, `Expected headings on ${route}`).toBeGreaterThan(0);
    expect(headings[0]?.level, `First heading on ${route} should be h1`).toBe(1);

    const skipped: Array<{ from: HeadingEntry; to: HeadingEntry }> = [];
    for (let i = 1; i < headings.length; i++) {
      const prev = headings[i - 1]!;
      const curr = headings[i]!;
      if (curr.level > prev.level + 1) {
        skipped.push({ from: prev, to: curr });
      }
    }
    expect(skipped, `Skipped heading levels on ${route}: ${JSON.stringify(skipped)}`).toEqual([]);
  }

  async function assertNoZeroHeadingCardSections(
    page: import('@playwright/test').Page,
    route: string,
  ): Promise<void> {
    const zeroHeadingSections = await page.evaluate(() => {
      const cardSections = Array.from(
        document.querySelectorAll<HTMLElement>('main section.vp-card, main section.vp-card-ai, main section.vp-halftone-cyan'),
      );
      return cardSections
        .filter((section) => {
          // Exclude pure table, tablist, or filter-bar containers that are labeled by caption/ARIA role
          if (section.querySelector(':scope > div > table > caption, :scope > table > caption')) return false;
          if (section.querySelector('[role="tablist"]')) return false;
          if (section.querySelector(':scope > input[type="text"]')) return false;
          return section.querySelector('h1, h2, h3, h4') === null;
        })
        .map((section) => ({
          className: section.className,
          snippet: (section.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
        }));
    });
    expect(
      zeroHeadingSections,
      `Found zero-heading <section> cards on ${route}: ${JSON.stringify(zeroHeadingSections)}`,
    ).toEqual([]);
  }

  test('Pulse (/) exposes complete heading outline in both region and GICS sector treemap modes', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 2, name: 'Global Developed Value Universe Map' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Market Movers & Value Leaders' })).toBeVisible();

    const regionHeadings = await collectMainHeadings(page);
    assertValidHeadingHierarchy(regionHeadings, '/ (region mode)');
    await assertNoZeroHeadingCardSections(page, '/');

    const h1Texts = regionHeadings.filter((h) => h.level === 1).map((h) => h.text);
    const h2Texts = regionHeadings.filter((h) => h.level === 2).map((h) => h.text);
    const regionH3Texts = regionHeadings.filter((h) => h.level === 3).map((h) => h.text);

    expect(h1Texts).toEqual(['Global Value Pulse']);
    expect(h2Texts).toEqual(
      expect.arrayContaining([
        'Global Developed Value Universe Map',
        expect.stringMatching(/Value Rotation Brief/i),
        'Market Movers & Value Leaders',
        'High-Signal Catalyst Wire',
        'Primary Filings Feed',
      ]),
    );
    expect(regionH3Texts).toEqual(
      expect.arrayContaining([
        'North America',
        'Western Europe',
        'Asia-Pacific',
        '1D Top Gainers',
        '1D Decliners',
        'Highest Shareholder Yield',
        'Deepest Value (F-Score ≥ 7)',
      ]),
    );

    // Switch treemap to GICS sector mode and verify sector group headers are h3 elements
    await page.getByRole('button', { name: 'By Sector' }).click();
    await expect(page.getByRole('heading', { level: 3, name: 'Financials' })).toBeVisible();

    const sectorHeadings = await collectMainHeadings(page);
    assertValidHeadingHierarchy(sectorHeadings, '/ (sector mode)');
    const sectorH3Texts = sectorHeadings.filter((h) => h.level === 3).map((h) => h.text);
    expect(sectorH3Texts).toEqual(expect.arrayContaining(['Financials', 'Energy', 'Health Care']));

    const pulseAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag22a'])
      .analyze();
    expect(pulseAxe.violations, JSON.stringify(pulseAxe.violations, null, 2)).toEqual([]);
  });

  test('Stock Workbench (/stocks/BBG001S5SJG6) exposes ValueTrapCard h2 and five h3 subsections linked via aria-labelledby', async ({ page }) => {
    await page.goto('/stocks/BBG001S5SJG6');
    const trapHeading = page.getByRole('heading', { level: 2, name: 'Value Thesis vs. Value Trap' });
    await expect(trapHeading).toBeVisible();

    const headings = await collectMainHeadings(page);
    assertValidHeadingHierarchy(headings, '/stocks/BBG001S5SJG6');
    await assertNoZeroHeadingCardSections(page, '/stocks/BBG001S5SJG6');

    const trapSection = page.locator('aside section.vp-card-ai');
    await expect(trapSection).toBeVisible();
    const headingId = await trapHeading.getAttribute('id');
    expect(headingId).toBeTruthy();
    await expect(trapSection).toHaveAttribute('aria-labelledby', headingId!);

    const trapH2s = trapSection.locator('h2');
    await expect(trapH2s).toHaveCount(1);
    await expect(trapH2s.first()).toHaveText('Value Thesis vs. Value Trap');

    const trapH3s = trapSection.locator('h3');
    await expect(trapH3s).toHaveCount(5);
    await expect(trapH3s).toHaveText([
      'Bull Case & Value Drivers',
      'Bear Case & Value-Trap Risks',
      '12-Month Catalysts',
      'Primary Sources',
      'Explicit Missing Context Flags (Anti-Hallucination)',
    ]);

    const workbenchAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag22a'])
      .analyze();
    expect(workbenchAxe.violations, JSON.stringify(workbenchAxe.violations, null, 2)).toEqual([]);
  });

  test('ETFs (/etfs) exposes look-through breakdown h3s and per-ETF sector exposure h3s', async ({ page }) => {
    await page.goto('/etfs');
    await expect(page.getByRole('heading', { level: 3, name: 'Look-Through Top Holdings' })).toBeVisible();

    const headings = await collectMainHeadings(page);
    assertValidHeadingHierarchy(headings, '/etfs');
    await assertNoZeroHeadingCardSections(page, '/etfs');

    const h1Texts = headings.filter((h) => h.level === 1).map((h) => h.text);
    const h2Texts = headings.filter((h) => h.level === 2).map((h) => h.text);
    const h3Texts = headings.filter((h) => h.level === 3).map((h) => h.text);

    expect(h1Texts).toEqual(['Anchor Global Value ETFs & Rebalancing Tracker']);
    expect(h2Texts).toEqual(
      expect.arrayContaining([
        'Interactive Portfolio X-Ray (Look-Through)',
        '7×7 Anchor ETF Pairwise Overlap Matrix',
        'Methodology Exposure Split: Sector-Relative Enhanced Value vs. Deep Absolute Value',
        'Consensus Global Value Holdings (Overlap ≥ 3 Anchor ETFs)',
        'May / Nov Rebalancing Diff Tracker',
      ]),
    );
    expect(h3Texts).toEqual(
      expect.arrayContaining([
        'Look-Through Top Holdings',
        'Look-Through Sectors',
        'Look-Through Countries',
        'IWVL Top Sectors',
        'VLUE Top Sectors',
        'DFIV Top Sectors',
        'EFV Top Sectors',
      ]),
    );
  });

  test('Wire (/wire) exposes PipelineStatusStrip h2 linked via aria-labelledby and valid heading outline', async ({ page }) => {
    await page.goto('/wire');
    const pipelineHeading = page.getByRole('heading', {
      level: 2,
      name: 'Daily Ingestion & Gemini Batch Pipeline',
    });
    await expect(pipelineHeading).toBeVisible();

    const headings = await collectMainHeadings(page);
    assertValidHeadingHierarchy(headings, '/wire');
    await assertNoZeroHeadingCardSections(page, '/wire');

    const pipelineSection = page.locator('main section.vp-halftone-cyan');
    await expect(pipelineSection).toBeVisible();
    const headingId = await pipelineHeading.getAttribute('id');
    expect(headingId).toBeTruthy();
    await expect(pipelineSection).toHaveAttribute('aria-labelledby', headingId!);
    await expect(pipelineSection.locator('h2')).toHaveCount(1);

    const h1Texts = headings.filter((h) => h.level === 1).map((h) => h.text);
    const h2Texts = headings.filter((h) => h.level === 2).map((h) => h.text);

    expect(h1Texts).toEqual(['Global Catalyst News & Primary Regulatory Filings']);
    expect(h2Texts).toEqual(
      expect.arrayContaining([
        'Daily Ingestion & Gemini Batch Pipeline',
        expect.stringMatching(/^Deduplicated Catalyst News Clusters/),
        expect.stringMatching(/^Official Regulatory Filings/),
      ]),
    );

    const wireAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag22a'])
      .analyze();
    expect(wireAxe.violations, JSON.stringify(wireAxe.violations, null, 2)).toEqual([]);
  });
});

test.describe('WCAG 2.2 SC 4.1.3 Status Messages (PageSkeleton & StatusAnnouncer)', () => {
  test('ComparePage exposes accessible loading skeleton and CompareHeader announces copy confirmation in en and ko', async ({ page }) => {
    let releaseCompare!: () => void;
    const compareGate = new Promise<void>((resolve) => {
      releaseCompare = resolve;
    });

    await page.route('**/api/compare*', async (route) => {
      await compareGate;
      await route.continue();
    }, { times: 1 });

    await page.goto('/compare');
    const loadingSkeleton = page.locator('[role="status"][aria-busy="true"]');
    await expect(loadingSkeleton).toBeVisible();
    await expect(loadingSkeleton).toContainText('Loading comparison');

    releaseCompare();
    await expect(page.getByText('Valuation & Shareholder Return Matrix')).toBeVisible();

    const copyBtn = page.getByRole('button', { name: 'Copy Share Link' });
    const statusRegion = page.locator('main [role="status"][aria-live="polite"][aria-atomic="true"].sr-only:not(#route-announcer)').first();
    await expect(statusRegion).toHaveText('');

    await copyBtn.click();
    await expect(statusRegion).toHaveText('Link Copied');

    // After the 1800ms reset timeout, clicking again re-announces
    await expect(statusRegion).toHaveText('', { timeout: 4000 });
    await page.getByRole('button', { name: 'Copy Share Link' }).click();
    await expect(statusRegion).toHaveText('Link Copied');

    // Switch to Korean locale and verify localized announcement
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(statusRegion).toHaveText('링크 복사됨');
  });

  test('PortfolioXRayCard sets aria-busy during recalculation and announces updates only after user interaction', async ({ page }) => {
    await page.goto('/etfs');
    await expect(page.getByText('Interactive Portfolio X-Ray (Look-Through)')).toBeVisible();

    const xraySection = page.locator('section', { hasText: /Portfolio X-Ray|포트폴리오 X-Ray/ });
    const statusRegion = xraySection.locator('[role="status"][aria-live="polite"][aria-atomic="true"].sr-only');
    const resultsRegion = xraySection.locator('[aria-busy]');

    // Wait for initial mount calculation to complete; initial load must remain silent
    await expect(resultsRegion).toBeVisible();
    await expect(resultsRegion).toHaveAttribute('aria-busy', 'false');
    await expect(statusRegion).toHaveText('');

    // Delay the next /api/etfs/xray request to observe aria-busy="true"
    let releaseXray!: () => void;
    const xrayGate = new Promise<void>((resolve) => {
      releaseXray = resolve;
    });
    await page.route('**/api/etfs/xray', async (route) => {
      await xrayGate;
      await route.continue();
    }, { times: 1 });

    await xraySection.getByRole('button', { name: 'Equal 7-ETF' }).click();
    await expect(resultsRegion).toHaveAttribute('aria-busy', 'true');
    await expect(statusRegion).toHaveText('');

    releaseXray();
    await expect(resultsRegion).toHaveAttribute('aria-busy', 'false');
    await expect(statusRegion).toHaveText('Portfolio X-Ray metrics updated');

    // Switch to Korean locale and verify localized message
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(statusRegion).toHaveText('포트폴리오 X-Ray 지표가 업데이트되었습니다');
  });
});


