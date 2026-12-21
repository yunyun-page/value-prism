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
