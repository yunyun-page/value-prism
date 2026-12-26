import type { TranslationKey } from '@/client/lib/i18n';
import type { SavedScreen } from '@/shared/types';

export interface ScreenerPreset {
  id: string;
  labelKey: TranslationKey;
  apply: {
    countries?: string[];
    etfs?: string[];
    minFScore?: number;
    maxFwdPe?: string;
    maxPb?: string;
    minShareholderYield?: string;
    minOverlap?: number;
  };
}

export type ScreenerFilterValues = SavedScreen['filters'];
