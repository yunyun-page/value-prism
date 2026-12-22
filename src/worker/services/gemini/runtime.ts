import { MODEL_RATE_LIMITS, type AllowedGeminiModel } from '@/shared/model-policy';
import type { CacheStore } from '@/worker/lib/cache';

export type GeminiRuntimeMode = 'disabled' | 'live-api' | 'deterministic-fallback';

/**
 * Explicit operator kill-switch: Gemini API outbound execution is DISABLED by default
 * unless GEMINI_ENABLED is explicitly set to "true".
 */
export function isGeminiEnabled(env?: { GEMINI_ENABLED?: string }): boolean {
  return env?.GEMINI_ENABLED?.trim().toLowerCase() === 'true';
}

export function getGeminiMode(env?: { GEMINI_ENABLED?: string; GEMINI_API_KEY?: string }): GeminiRuntimeMode {
  if (!isGeminiEnabled(env)) return 'disabled';
  return env?.GEMINI_API_KEY?.trim() ? 'live-api' : 'deterministic-fallback';
}

/** Google API daily quotas reset at midnight Pacific Time. */
export function pacificDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function modelUsageKey(modelId: AllowedGeminiModel, date: Date = new Date()): string {
  return `gemini:model:${modelId}:${pacificDateKey(date)}`;
}

export async function readModelUsage(
  cache: CacheStore | null | undefined,
  modelId: AllowedGeminiModel,
): Promise<number> {
  if (!cache) return 0;
  try {
    return Number.parseInt((await cache.get(modelUsageKey(modelId))) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

export interface ModelUsageSummaryRow {
  modelId: AllowedGeminiModel;
  usedToday: number;
  dailyLimit: number;
  exhausted: boolean;
}

export async function readModelUsageSummary(
  cache: CacheStore | null | undefined,
  models: AllowedGeminiModel[],
): Promise<ModelUsageSummaryRow[]> {
  return Promise.all(
    models.map(async (modelId) => {
      const usedToday = await readModelUsage(cache, modelId);
      const dailyLimit = MODEL_RATE_LIMITS[modelId].rpd;
      return { modelId, usedToday, dailyLimit, exhausted: usedToday >= dailyLimit };
    }),
  );
}
