import type { TranslationKey } from '@/client/lib/i18n';
import type { RegionGroup, ValueStyleTag } from '@/shared/types';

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

export interface ScreenerFilterValues {
  countries: string[];
  regions: RegionGroup[];
  sectors: string[];
  etfs: string[];
  styles: ValueStyleTag[];
  minFScore: number;
  minOverlap: number;
  maxFwdPe: string;
  maxPb: string;
  minFcfYield: string;
  minShareholderYield: string;
  thesisStatus: string;
  currency: 'NATIVE' | 'USD';
  sortBy: string;
  sortDir: 'asc' | 'desc';
  q: string;
}
