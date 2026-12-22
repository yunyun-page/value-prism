import type { CacheStore } from '@/worker/lib/cache';

export const DEFAULT_TWELVE_DATA_MINUTE_CAP = 7;
export const DEFAULT_TWELVE_DATA_DAILY_CAP = 700;

export interface MarketDataQuotaStatus {
  dailyUsed: number;
  dailyCap: number;
  minuteUsed: number;
  minuteCap: number;
  restrictedExchanges: string[];
}

function getQuotaKeys(now = new Date()) {
  const iso = now.toISOString();
  return {
    dayKey: `quota:twelvedata:day:${iso.slice(0, 10)}`,
    minKey: `quota:twelvedata:min:${iso.slice(0, 16)}`,
  };
}

export async function readMarketDataQuota(
  cache?: CacheStore,
  dailyCap = DEFAULT_TWELVE_DATA_DAILY_CAP,
  minuteCap = DEFAULT_TWELVE_DATA_MINUTE_CAP,
): Promise<MarketDataQuotaStatus> {
  if (!cache) {
    return { dailyUsed: 0, dailyCap, minuteUsed: 0, minuteCap, restrictedExchanges: [] };
  }
  const { dayKey, minKey } = getQuotaKeys();
  const [dayRaw, minRaw, restrictedRaw] = await Promise.all([
    cache.get(dayKey),
    cache.get(minKey),
    cache.get('twelvedata:restricted_list'),
  ]);
  let restrictedExchanges: string[] = [];
  if (restrictedRaw) {
    try {
      restrictedExchanges = JSON.parse(restrictedRaw) as string[];
    } catch {
      restrictedExchanges = [];
    }
  }
  return {
    dailyUsed: Number.parseInt(dayRaw ?? '0', 10) || 0,
    dailyCap,
    minuteUsed: Number.parseInt(minRaw ?? '0', 10) || 0,
    minuteCap,
    restrictedExchanges,
  };
}

export async function consumeMarketDataCredit(
  cache?: CacheStore,
  dailyCap = DEFAULT_TWELVE_DATA_DAILY_CAP,
  minuteCap = DEFAULT_TWELVE_DATA_MINUTE_CAP,
): Promise<boolean> {
  if (!cache) return true;
  const { dayKey, minKey } = getQuotaKeys();
  const [dayRaw, minRaw] = await Promise.all([cache.get(dayKey), cache.get(minKey)]);
  const dailyUsed = Number.parseInt(dayRaw ?? '0', 10) || 0;
  const minuteUsed = Number.parseInt(minRaw ?? '0', 10) || 0;
  if (dailyUsed >= dailyCap || minuteUsed >= minuteCap) {
    return false;
  }
  await Promise.all([
    cache.put(dayKey, String(dailyUsed + 1), 90_000),
    cache.put(minKey, String(minuteUsed + 1), 75),
  ]);
  return true;
}
