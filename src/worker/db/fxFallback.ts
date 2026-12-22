import type { FxRate } from '@/shared/types';

export const SEED_AS_OF_DATE = '2026-12-04';
export const SEED_SECURITY_COUNT = 45;

export const SEED_ECB_FX_RATES: FxRate[] = [
  { baseCurrency: 'USD', quoteCurrency: 'USD', rate: 1.0, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'EUR', rate: 0.942, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'GBP', rate: 0.785, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'JPY', rate: 151.4, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'CAD', rate: 1.398, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'AUD', rate: 1.535, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'CHF', rate: 0.882, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'SEK', rate: 10.88, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'DKK', rate: 7.02, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'NOK', rate: 11.04, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'SGD', rate: 1.34, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'HKD', rate: 7.78, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'NZD', rate: 1.69, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
  { baseCurrency: 'USD', quoteCurrency: 'ILS', rate: 3.65, provider: 'ecb', asOfDate: SEED_AS_OF_DATE },
];

export const SEED_ECB_RATE_MAP: Record<string, number> = Object.fromEntries(
  SEED_ECB_FX_RATES.map((r) => [r.quoteCurrency, r.rate]),
);
