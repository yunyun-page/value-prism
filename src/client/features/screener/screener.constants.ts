import type { TranslationKey } from '@/client/lib/i18n';
import { ALLOWED_COUNTRY_CODES } from '@/shared/allowlist';
import type { RegionGroup, ValueStyleTag } from '@/shared/types';
import type { ScreenerPreset } from './screener.types';

export const COUNTRIES = [...ALLOWED_COUNTRY_CODES];
export const PAGE_SIZE = 25;
export const ANCHOR_ETFS = ['IWVL', 'XDEV', 'EFV', 'VLUE', 'VTV', 'DFIV', 'AVDV'];
export const REGIONS: RegionGroup[] = ['North America', 'Western Europe', 'Asia-Pacific'];
export const GICS_SECTORS = [
  'Financials',
  'Energy',
  'Industrials',
  'Information Technology',
  'Health Care',
  'Consumer Discretionary',
  'Consumer Staples',
  'Materials',
  'Communication Services',
  'Utilities',
] as const;
export const VALUE_STYLES: Array<{ id: ValueStyleTag; labelKey: TranslationKey }> = [
  { id: 'sector_relative_value', labelKey: 'style.sectorRelative' },
  { id: 'deep_absolute_value', labelKey: 'style.deepValue' },
  { id: 'small_cap_value', labelKey: 'style.smallCap' },
  { id: 'cap_weighted_value', labelKey: 'style.capWeighted' },
  { id: 'consensus_global_value', labelKey: 'style.consensus' },
];

export const VALUE_PRESETS: ScreenerPreset[] = [
  { id: 'deep-quality', labelKey: 'screener.preset.deepQuality', apply: { maxFwdPe: '11', minFScore: 7 } },
  { id: 'high-yield', labelKey: 'screener.preset.highYield', apply: { minShareholderYield: '6' } },
  { id: 'consensus', labelKey: 'screener.preset.consensus', apply: { minOverlap: 3 } },
  { id: 'japan-gov', labelKey: 'screener.preset.japanGov', apply: { countries: ['JP'], minFScore: 6 } },
  { id: 'small-cap', labelKey: 'screener.preset.smallCap', apply: { etfs: ['AVDV'] } },
  { id: 'low-pb', labelKey: 'screener.preset.lowPb', apply: { maxPb: '1.2', minFScore: 6 } },
];
