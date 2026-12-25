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

    // 2. Mobile viewport (375x812) where TopNav adds the secondary navigation row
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
    expect(mobileMetrics.headerHeight).toBeGreaterThanOrEqual(106);
    expect(mobileMetrics.scrollPaddingTop).toBeGreaterThanOrEqual(118);
    expect(mobileMetrics.scrollPaddingTop).toBeGreaterThanOrEqual(Math.ceil(mobileMetrics.headerHeight) + 12);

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


