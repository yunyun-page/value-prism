import { GoogleGenAI } from '@google/genai';
import {
  assertAllowedGeminiModel,
  MODEL_RATE_LIMITS,
  type AllowedGeminiModel,
} from '@/shared/model-policy';
import type { CacheStore } from '@/worker/lib/cache';
import {
  getGeminiMode,
  isGeminiEnabled,
  modelUsageKey,
  pacificDateKey,
  readModelUsage,
  readModelUsageSummary,
  type GeminiRuntimeMode,
  type ModelUsageSummaryRow,
} from './runtime';

export {
  getGeminiMode,
  isGeminiEnabled,
  modelUsageKey,
  pacificDateKey,
  readModelUsage,
  readModelUsageSummary,
  type GeminiRuntimeMode,
  type ModelUsageSummaryRow,
};

export interface GeminiClients {
  v1: GoogleGenAI;
  v1beta: GoogleGenAI;
  isLive: boolean;
}

/**
 * Creates official @google/genai v3.5+ clients for both v1 (Interactions/Models)
 * and v1beta (Decisions API for gemini-decision-1).
 * Always returns null when enabled !== true, guaranteeing zero outbound Gemini API calls.
 */
export function createGeminiClients(apiKey?: string, enabled = false): GeminiClients | null {
  if (!enabled) return null;
  if (!apiKey || !apiKey.trim()) return null;
  return {
    v1: new GoogleGenAI({ apiKey: apiKey.trim() }),
    v1beta: new GoogleGenAI({ apiKey: apiKey.trim(), apiVersion: 'v1beta' }),
    isLive: true,
  };
}

export function validateModel<T extends AllowedGeminiModel>(modelId: T): T {
  assertAllowedGeminiModel(modelId);
  return modelId;
}

// ---------------------------------------------------------------------------
// Free-tier quota routing: daily (RPD) counters in KV, error classification,
// exponential-backoff retries, and model-chain cascade (advanced tasks).
// ---------------------------------------------------------------------------

const USAGE_TTL_SECONDS = 86400 * 2;
const PACING_TTL_SECONDS = 3600;

interface DirtyUsageEntry {
  mapKey: string;
  kvKey: string;
}

interface GeminiCacheState {
  pacingLocks: Map<AllowedGeminiModel, Promise<void>>;
  pacingNextAllowedMs: Map<AllowedGeminiModel, number>;
  dirtyPacingModels: Set<AllowedGeminiModel>;
  usageCounts: Map<string, number>;
  usageHydrations: Map<string, Promise<number>>;
  dirtyUsageEntries: Map<string, DirtyUsageEntry>;
  batchDepth: number;
}

const geminiCacheStates = new WeakMap<CacheStore, GeminiCacheState>();

function getGeminiCacheState(cache: CacheStore): GeminiCacheState {
  let state = geminiCacheStates.get(cache);
  if (!state) {
    state = {
      pacingLocks: new Map(),
      pacingNextAllowedMs: new Map(),
      dirtyPacingModels: new Set(),
      usageCounts: new Map(),
      usageHydrations: new Map(),
      dirtyUsageEntries: new Map(),
      batchDepth: 0,
    };
    geminiCacheStates.set(cache, state);
  }
  return state;
}

function usageStateKey(modelId: AllowedGeminiModel, dateKey: string): string {
  return `${modelId}:${dateKey}`;
}

function usageKvKey(modelId: AllowedGeminiModel, dateKey: string): string {
  return `gemini:model:${modelId}:${dateKey}`;
}

async function withModelPacingLock<T>(
  state: GeminiCacheState,
  modelId: AllowedGeminiModel,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = state.pacingLocks.get(modelId) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = prev.then(() => next);
  state.pacingLocks.set(modelId, tail);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (state.pacingLocks.get(modelId) === tail) {
      state.pacingLocks.delete(modelId);
    }
  }
}

async function hydrateModelUsage(
  cache: CacheStore,
  state: GeminiCacheState,
  modelId: AllowedGeminiModel,
  dateKey: string,
): Promise<number> {
  const mapKey = usageStateKey(modelId, dateKey);
  const existing = state.usageCounts.get(mapKey);
  if (existing !== undefined) return existing;

  let pending = state.usageHydrations.get(mapKey);
  if (!pending) {
    const kvKey = usageKvKey(modelId, dateKey);
    pending = (async () => {
      let hydrated = 0;
      try {
        hydrated = Number.parseInt((await cache.get(kvKey)) ?? '0', 10) || 0;
      } catch {
        // Best-effort hydration: default to 0 when KV read fails.
      }
      const current = state.usageCounts.get(mapKey);
      const finalValue = current !== undefined ? Math.max(current, hydrated) : hydrated;
      state.usageCounts.set(mapKey, finalValue);
      state.usageHydrations.delete(mapKey);
      return finalValue;
    })();
    state.usageHydrations.set(mapKey, pending);
  }
  return pending;
}

/**
 * Flushes any dirty in-memory Gemini usage counters and pacing timestamps
 * associated with `cache` back to KV in parallel. Best-effort per key.
 */
export async function flushGeminiKvState(cache: CacheStore | null | undefined): Promise<void> {
  if (!cache) return;
  const state = geminiCacheStates.get(cache);
  if (!state) return;

  const usageEntries = Array.from(state.dirtyUsageEntries.values());
  state.dirtyUsageEntries.clear();

  const pacingModels = Array.from(state.dirtyPacingModels);
  state.dirtyPacingModels.clear();

  const writes: Array<Promise<void>> = [];

  for (const entry of usageEntries) {
    const count = state.usageCounts.get(entry.mapKey);
    if (count === undefined) continue;
    writes.push(
      cache.put(entry.kvKey, String(count), USAGE_TTL_SECONDS).catch(() => {
        // Best-effort KV flush: retain in-memory accuracy without failing the stage.
      }),
    );
  }

  for (const modelId of pacingModels) {
    const nextAllowedMs = state.pacingNextAllowedMs.get(modelId);
    if (nextAllowedMs === undefined) continue;
    writes.push(
      cache.put(modelPacingKey(modelId), String(nextAllowedMs), PACING_TTL_SECONDS).catch(() => {
        // Best-effort KV flush: pacing is a safety margin, not a correctness gate.
      }),
    );
  }

  if (writes.length > 0) {
    await Promise.all(writes);
  }
}

/**
 * Executes `fn` with deferred KV batching for Gemini usage counters and pacing
 * timestamps on `cache`, flushing all dirty keys once in `finally`.
 */
export async function withGeminiKvBatch<T>(
  cache: CacheStore | null | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  if (!cache) return fn();
  const state = getGeminiCacheState(cache);
  state.batchDepth += 1;
  try {
    return await fn();
  } finally {
    state.batchDepth = Math.max(0, state.batchDepth - 1);
    if (state.batchDepth === 0) {
      await flushGeminiKvState(cache);
    }
  }
}

export async function recordModelUsage(
  cache: CacheStore | null | undefined,
  modelId: AllowedGeminiModel,
): Promise<number> {
  if (!cache) return 0;
  const state = getGeminiCacheState(cache);
  const dateKey = pacificDateKey();
  const mapKey = usageStateKey(modelId, dateKey);
  const kvKey = usageKvKey(modelId, dateKey);

  await hydrateModelUsage(cache, state, modelId, dateKey);
  const next = (state.usageCounts.get(mapKey) ?? 0) + 1;
  state.usageCounts.set(mapKey, next);

  if (state.batchDepth > 0) {
    state.dirtyUsageEntries.set(mapKey, { mapKey, kvKey });
    return next;
  }

  try {
    await cache.put(kvKey, String(next), USAGE_TTL_SECONDS);
  } catch {
    // Best-effort persistence: in-memory counter remains authoritative for this cache instance.
  }
  return next;
}

/** Pins a model at its daily cap so later calls cascade without trying it again. */
export async function markModelExhausted(
  cache: CacheStore | null | undefined,
  modelId: AllowedGeminiModel,
): Promise<void> {
  if (!cache) return;
  const state = getGeminiCacheState(cache);
  const dateKey = pacificDateKey();
  const mapKey = usageStateKey(modelId, dateKey);
  const kvKey = usageKvKey(modelId, dateKey);
  const rpd = MODEL_RATE_LIMITS[modelId].rpd;

  state.usageCounts.set(mapKey, rpd);
  state.dirtyUsageEntries.delete(mapKey);

  try {
    await cache.put(kvKey, String(rpd), USAGE_TTL_SECONDS);
  } catch {
    // Best-effort: the next call re-discovers the quota error and cascades anyway.
  }
}

export async function isModelExhaustedToday(
  cache: CacheStore | null | undefined,
  modelId: AllowedGeminiModel,
): Promise<boolean> {
  if (!cache) return false;
  const state = getGeminiCacheState(cache);
  const dateKey = pacificDateKey();
  const used = await hydrateModelUsage(cache, state, modelId, dateKey);
  return used >= MODEL_RATE_LIMITS[modelId].rpd;
}

/**
 * Minimum spacing between attempts for a model so a minute window never
 * exceeds its RPM cap: 60s / RPM with a 10% safety margin
 * (hydrogen-class RPM 5 -> ~13.2s, Flash Lite RPM 15 -> ~4.4s).
 */
export function modelPacingIntervalMs(modelId: AllowedGeminiModel): number {
  return Math.ceil((60_000 / MODEL_RATE_LIMITS[modelId].rpm) * 1.1);
}

export function modelPacingKey(modelId: AllowedGeminiModel): string {
  return `gemini:pacing:${modelId}`;
}

/**
 * Waits until the model's next pacing slot behind a per-model in-process mutex,
 * then reserves the following slot in memory before releasing the mutex for the
 * outbound Gemini API call. KV writes are batched or asynchronous and best-effort.
 */
export async function acquirePacingSlot(
  cache: CacheStore | null | undefined,
  modelId: AllowedGeminiModel,
  sleep: (ms: number) => Promise<void>,
): Promise<void> {
  if (!cache) return;
  const state = getGeminiCacheState(cache);
  let nextSlotToPersist: number | null = null;

  await withModelPacingLock(state, modelId, async () => {
    let nextAllowedMs = state.pacingNextAllowedMs.get(modelId);
    if (nextAllowedMs === undefined) {
      try {
        const raw = await cache.get(modelPacingKey(modelId));
        nextAllowedMs = raw ? Number.parseInt(raw, 10) || 0 : 0;
      } catch {
        nextAllowedMs = 0;
      }
    }

    const waitMs = nextAllowedMs - Date.now();
    if (waitMs > 0) {
      await sleep(waitMs);
    }

    const nextSlotMs = Date.now() + modelPacingIntervalMs(modelId);
    state.pacingNextAllowedMs.set(modelId, nextSlotMs);

    if (state.batchDepth > 0) {
      state.dirtyPacingModels.add(modelId);
    } else {
      nextSlotToPersist = nextSlotMs;
    }
  });

  if (nextSlotToPersist !== null) {
    void cache.put(modelPacingKey(modelId), String(nextSlotToPersist), PACING_TTL_SECONDS).catch(() => {
      // Pacing is a safety margin, not a correctness gate: proceed on KV failure.
    });
  }
}

export type GeminiErrorKind = 'quota_exceeded' | 'rate_limit_exceeded' | 'too_many_requests' | 'model_not_found' | 'other';

function errorStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const rec = err as Record<string, unknown>;
  const status = rec['status'] ?? rec['statusCode'] ?? rec['code'];
  return typeof status === 'number' ? status : undefined;
}

function errorText(err: unknown): string {
  if (err instanceof Error) {
    const rec = err as unknown as Record<string, unknown>;
    const parts = [err.name, err.message, String(rec['code'] ?? ''), String(rec['status'] ?? '')];
    try {
      parts.push(JSON.stringify(err));
    } catch {
      // Non-serializable error payloads: name/message are enough to classify.
    }
    return parts.join(' ').toLowerCase();
  }
  return String(err ?? '').toLowerCase();
}

/**
 * Classifies a Gemini failure against the free-tier error vocabulary:
 * - `quota_exceeded`: daily (RPD) quota spent -> cascade to the next model, no retry.
 * - `rate_limit_exceeded` / `too_many_requests`: per-minute (RPM/TPM) or burst 429 ->
 *   exponential backoff, then cascade.
 * - `model_not_found`: model ID unavailable on this key -> pin exhausted, cascade.
 */
export function classifyGeminiError(err: unknown): GeminiErrorKind {
  const text = errorText(err);
  const status = errorStatus(err);

  if (status === 404 || /model[^a-z0-9]+not[^a-z0-9]+found|not_found|is not supported|no longer available/.test(text)) {
    return 'model_not_found';
  }
  if (text.includes('quota_exceeded')) return 'quota_exceeded';
  if (text.includes('rate_limit_exceeded')) return 'rate_limit_exceeded';
  if (text.includes('too_many_requests')) return 'too_many_requests';

  const resourceExhausted = text.includes('resource_exhausted');
  const mentionsDaily =
    /per[\s_-]?day|daily|per[\s_-]?date|rpd|day[\s_-]?quota|quota[\s_-]?day/.test(text);
  if (resourceExhausted && mentionsDaily) return 'quota_exceeded';

  const mentionsMinute =
    /per[\s_-]?minute|rpm|per[\s_-]?min\b|tpm|token/.test(text);
  if (resourceExhausted && mentionsMinute) return 'rate_limit_exceeded';
  if (status === 429 || text.includes('429')) {
    // Unclassified 429s are burst/per-minute limits until proven daily.
    return mentionsDaily ? 'quota_exceeded' : 'rate_limit_exceeded';
  }
  if (resourceExhausted) return 'rate_limit_exceeded';
  return 'other';
}

export interface ModelCascadeOptions {
  cache?: CacheStore | null;
  /** Retries per model for rate/burst 429s before cascading. Default 2 (3 attempts). */
  rateRetries?: number;
  /** Base backoff in ms; delay is base * 2^attempt + jitter. Default 1000. */
  baseBackoffMs?: number;
  /** Injectable sleeper for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface ModelCascadeResult<T> {
  result: T;
  modelUsed: AllowedGeminiModel;
}

export class GeminiQuotaExhaustedError extends Error {
  readonly modelId: AllowedGeminiModel;
  constructor(modelId: AllowedGeminiModel) {
    super(`Gemini daily quota exhausted for every model in the chain (last: ${modelId})`);
    this.name = 'GeminiQuotaExhaustedError';
    this.modelId = modelId;
  }
}

/**
 * Thrown when per-minute (RPM/burst) limits persist after backoff retries.
 * Rate limits never cascade to the next model: only daily (RPD) exhaustion does.
 * Callers degrade this single task to its deterministic fallback.
 */
export class GeminiRateLimitedError extends Error {
  readonly modelId: AllowedGeminiModel;
  constructor(modelId: AllowedGeminiModel) {
    super(`Gemini per-minute rate limit persisted for ${modelId} after backoff retries`);
    this.name = 'GeminiRateLimitedError';
    this.modelId = modelId;
  }
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `call` against each model in `chain` in order:
 * - models already at their daily cap (KV counter) are skipped,
 * - every attempt first acquires a pacing slot (minimum spacing from the
 *   model's RPM cap) and increments the daily counter, so failed attempts
 *   count against the quota exactly as the provider counts them,
 * - `quota_exceeded` / `model_not_found` pin the model exhausted and cascade
 *   to the next model (the only path that descends the chain),
 * - `rate_limit_exceeded` / `too_many_requests` back off exponentially and
 *   retry the SAME model; if the minute limit persists the cascade stops
 *   with GeminiRateLimitedError and the caller falls back for that one task,
 * - any other error propagates to the caller (deterministic fallback).
 */
export async function withModelCascade<T>(
  chain: AllowedGeminiModel[],
  call: (model: AllowedGeminiModel) => Promise<T>,
  options: ModelCascadeOptions = {},
): Promise<ModelCascadeResult<T>> {
  const cache = options.cache ?? null;
  const rateRetries = options.rateRetries ?? 2;
  const baseBackoffMs = options.baseBackoffMs ?? 1000;
  const sleep = options.sleep ?? defaultSleep;

  let lastModel = chain[chain.length - 1];
  for (const model of chain) {
    lastModel = model;
    if (cache && (await isModelExhaustedToday(cache, model))) continue;

    for (let attempt = 0; attempt <= rateRetries; attempt += 1) {
      if (cache && attempt > 0 && (await isModelExhaustedToday(cache, model))) break;
      await acquirePacingSlot(cache, model, sleep);
      if (cache && (await isModelExhaustedToday(cache, model))) break;
      await recordModelUsage(cache, model);
      try {
        const result = await call(model);
        return { result, modelUsed: model };
      } catch (err) {
        const kind = classifyGeminiError(err);
        if (kind === 'quota_exceeded' || kind === 'model_not_found') {
          await markModelExhausted(cache, model);
          break;
        }
        if (kind === 'rate_limit_exceeded' || kind === 'too_many_requests') {
          if (attempt < rateRetries) {
            const backoff = baseBackoffMs * 2 ** attempt + Math.floor(Math.random() * 250);
            await sleep(backoff);
            continue;
          }
          // Minute limits do not descend the chain: stop here and let the
          // caller degrade this single task to its deterministic fallback.
          throw new GeminiRateLimitedError(model);
        }
        throw err;
      }
    }
  }
  throw new GeminiQuotaExhaustedError(lastModel);
}

/**
 * Bounds a cascade call that can otherwise hang indefinitely on a degraded
 * model endpoint (observed >900s for a single interactions.create during a
 * Gemini slowdown, which also lost the whole sync run record when the
 * scheduler client timed out). On deadline the awaited promise rejects and
 * the caller degrades to its deterministic fallback; the abandoned cascade
 * keeps running in the background and is silenced.
 */
export async function withDeadline<T>(promise: Promise<T>, deadlineMs: number, label: string): Promise<T> {
  const guarded = promise.catch(() => {
    // Late rejection of the abandoned cascade after the deadline wins the race.
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} exceeded ${deadlineMs}ms deadline`)), deadlineMs);
  });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    if (timer) clearTimeout(timer);
    void guarded;
  }
}
