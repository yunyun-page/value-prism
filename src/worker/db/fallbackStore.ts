import type { SavedScreen, StoredPortfolioPosition } from '@/shared/types';

/**
 * In-memory fallback stores used only when no D1 binding is present (local dev,
 * preview, and tests). Production always persists through D1 tables; isolating
 * these maps here keeps seed-mode/test-only state out of the D1 repository paths
 * (Track C1).
 */
export const IN_MEMORY_WATCHLISTS = new Map<string, string[]>();
export const IN_MEMORY_SAVED_SCREENS = new Map<string, SavedScreen[]>();
export const IN_MEMORY_PORTFOLIOS = new Map<string, StoredPortfolioPosition[]>();
export const IN_MEMORY_ALERTS = new Map<
  string,
  Array<{
    id: string;
    shareClassFigi: string;
    alertType: 'price_above' | 'price_below';
    threshold: number;
    currency: string;
    active: number;
    createdAt: string;
    lastTriggeredAt: string | null;
  }>
>();
