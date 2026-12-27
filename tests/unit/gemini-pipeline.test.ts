import { describe, expect, it, vi } from 'vitest';
import { InMemoryCacheStore } from '@/worker/lib/cache';
import { evaluateNewsMateriality } from '@/worker/services/gemini/gate';
import { buildTriageBatchJsonl, triageNewsItem } from '@/worker/services/gemini/triage';
import { analyzeValueTrap } from '@/worker/services/gemini/valueTrapAnalyst';
import { clusterNewsEvents, cosineSimilarity, embedTexts } from '@/worker/services/gemini/embeddings';
import {
  classifyGeminiError,
  createGeminiClients,
  GeminiQuotaExhaustedError,
  GeminiRateLimitedError,
  getGeminiMode,
  isGeminiEnabled,
  modelPacingIntervalMs,
  modelUsageKey,
  pacificDateKey,
  withDeadline,
  withModelCascade,
  type GeminiClients,
} from '@/worker/services/gemini/client';
import { ADVANCED_MODEL_CHAIN, MODEL_RATE_LIMITS } from '@/shared/model-policy';
import { GeminiBatchOrchestrator } from '@/worker/services/gemini/batchWorker';
import { SEED_SECURITIES } from '@/worker/db/seedData';

function quotaError(): Error {
  return Object.assign(new Error('quota_exceeded: daily limit reached'), { status: 429 });
}
function rateError(): Error {
  return Object.assign(new Error('too_many_requests: slow down'), { status: 429 });
}

describe('Google Gemini pipeline with free-tier cascade routing', () => {
  it('routes news through gemini-decision-1 v1beta Decisions API with 0 output tokens', async () => {
    const mockClients = {
      isLive: true,
      v1: {} as GeminiClients['v1'],
      v1beta: {
        decisions: {
          create: vi.fn().mockResolvedValue({
            answers: {
              is_fundamental_catalyst: { type: 'noul', noul: 0.92, confidence: 0.95 },
              catalyst_priority: { type: 'choice', choice: 'high' },
            },
          }),
        },
      } as unknown as GeminiClients['v1beta'],
    };

    const res = await evaluateNewsMateriality('Shell launches $3.5B buyback', mockClients);
    expect(res.modelId).toBe('gemini-decision-1');
    expect(res.isFundamentalCatalyst).toBe(true);
    expect(res.outputTokensUsed).toBe(0);
  });

  it('degrades the gate to the keyword fallback when the Decisions quota is spent', async () => {
    const mockClients = {
      isLive: true,
      v1: {} as GeminiClients['v1'],
      v1beta: {
        decisions: { create: vi.fn().mockRejectedValue(quotaError()) },
      } as unknown as GeminiClients['v1beta'],
    } as GeminiClients;

    const hit = await evaluateNewsMateriality('Shell launches $3.5B buyback', mockClients, new InMemoryCacheStore());
    expect(hit.isFundamentalCatalyst).toBe(true);
    const miss = await evaluateNewsMateriality('Stock ticks up quietly', mockClients, new InMemoryCacheStore());
    expect(miss.isFundamentalCatalyst).toBe(false);
  });

  it('falls back to the keyword gate when the Decisions answer lacks a noul score', async () => {
    const mockClients = {
      isLive: true,
      v1: {} as GeminiClients['v1'],
      v1beta: {
        decisions: {
          create: vi.fn().mockResolvedValue({
            answers: {
              // Shape drift: no numeric noul field to parse.
              is_fundamental_catalyst: { type: 'score', score: 0.9 },
              catalyst_priority: { type: 'choice', choice: 'high' },
            },
          }),
        },
      } as unknown as GeminiClients['v1beta'],
    } as GeminiClients;

    const hit = await evaluateNewsMateriality('Shell launches $3.5B buyback', mockClients, new InMemoryCacheStore());
    expect(hit.isFundamentalCatalyst).toBe(true);
    const miss = await evaluateNewsMateriality('Stock ticks up quietly', mockClients, new InMemoryCacheStore());
    expect(miss.isFundamentalCatalyst).toBe(false);
  });

  it('passes explicit catalyst headlines even when the live gate scores them low', async () => {
    const mockClients = {
      isLive: true,
      v1: {} as GeminiClients['v1'],
      v1beta: {
        decisions: {
          create: vi.fn().mockResolvedValue({
            answers: {
              is_fundamental_catalyst: { type: 'noul', noul: 0.3, confidence: 0.7 },
              catalyst_priority: { type: 'choice', choice: 'noise_price_chatter' },
            },
          }),
        },
      } as unknown as GeminiClients['v1beta'],
    } as GeminiClients;

    const hit = await evaluateNewsMateriality('Shell launches $3.5B buyback', mockClients, new InMemoryCacheStore());
    expect(hit.isFundamentalCatalyst).toBe(true);
    expect(hit.priority).toBe('high');
    const miss = await evaluateNewsMateriality('Stock ticks up quietly', mockClients, new InMemoryCacheStore());
    expect(miss.isFundamentalCatalyst).toBe(false);
  });

  it('builds Batch JSONL for gemini-3.5-flash-lite and validates flattened Zod triage output', async () => {
    const jsonl = buildTriageBatchJsonl([
      {
        id: 'n1',
        headline: 'トヨタ自動車、自己株券買付状況報告書を提出',
        shortSnippet: '11月度の自己株式取得実績を公表',
        language: 'ja',
        canonicalUrl: 'https://disclosure2.edinet-fsa.go.jp/WZEK0040.aspx?7203',
      },
    ]);
    expect(jsonl).toContain('gemini-3.5-flash-lite');
    expect(jsonl).toContain('application/json');

    const res = await triageNewsItem(
      {
        id: 'n1',
        headline: 'Toyota monthly share buyback disclosure',
        shortSnippet: 'EDINET 220 buyback report',
        language: 'ja',
        canonicalUrl: 'https://disclosure2.edinet-fsa.go.jp/WZEK0040.aspx?7203',
      },
      null,
    );
    expect(res.triage.catalystType).toBe('buyback');
    expect(res.provenance.regulation).toBe('EU_AI_ACT_ART_50');
    expect(res.provenance.modelId).toBe('gemini-3.5-flash-lite');
  });

  it('falls back deterministically when Flash Lite quota is spent (simple task has no cascade)', async () => {
    const mockClients = {
      isLive: true,
      v1beta: {} as GeminiClients['v1beta'],
      v1: { interactions: { create: vi.fn().mockRejectedValue(quotaError()) } },
    } as unknown as GeminiClients;

    const res = await triageNewsItem(
      {
        id: 'n2',
        headline: 'Shell buyback program',
        shortSnippet: 'Shell repurchase update',
        language: 'en',
        canonicalUrl: 'https://example.com/shell',
      },
      mockClients,
      new InMemoryCacheStore(),
    );
    expect(res.triage.catalystType).toBe('buyback');
    expect(res.provenance.modelId).toBe('gemini-3.5-flash-lite');
  });

  it('clusters duplicate articles within 48h when cosine similarity >= 0.86', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 5);
    const baseMs = Date.parse('2026-12-05T00:00:00Z');
    const clusters = clusterNewsEvents([
      { id: 'a1', publishedAtMs: baseMs, embedding: [0.99, 0.1, 0] },
      { id: 'a2', publishedAtMs: baseMs + 3600_000, embedding: [0.98, 0.12, 0] }, // duplicate within 48h
      { id: 'a3', publishedAtMs: baseMs + 72 * 3600_000, embedding: [0.99, 0.1, 0] }, // outside 48h window
    ]);
    expect(clusters).toHaveLength(2);
    expect(clusters[0].memberIds).toEqual(['a1', 'a2']);
  });

  it('classifies free-tier 429 errors into quota vs rate vs burst vs not-found', () => {
    expect(classifyGeminiError(new Error('quota_exceeded'))).toBe('quota_exceeded');
    expect(
      classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED quota exceeded for metric generativelanguage.googleapis.com/generate_content_free_tier_requests per day')),
    ).toBe('quota_exceeded');
    expect(classifyGeminiError(new Error('rate_limit_exceeded: RPM'))).toBe('rate_limit_exceeded');
    expect(classifyGeminiError(new Error('too_many_requests'))).toBe('too_many_requests');
    expect(classifyGeminiError(Object.assign(new Error('HTTP 429'), { status: 429 }))).toBe('rate_limit_exceeded');
    expect(classifyGeminiError(Object.assign(new Error('model not found'), { status: 404 }))).toBe('model_not_found');
    expect(classifyGeminiError(new Error('upstream 500'))).toBe('other');
  });

  it('cascades hydrogen quota_exceeded to 3.8 Flash, pins the daily counter, and skips spent models', async () => {
    const cache = new InMemoryCacheStore();
    const calls: string[] = [];
    const delays: number[] = [];

    const first = await withModelCascade(
      ADVANCED_MODEL_CHAIN,
      async (model) => {
        calls.push(model);
        if (model === 'gemini-4-hydrogen') throw quotaError();
        return `ok:${model}`;
      },
      { cache, sleep: async (ms) => { delays.push(ms); } },
    );
    expect(first.result).toBe('ok:gemini-3.8-flash');
    expect(first.modelUsed).toBe('gemini-3.8-flash');
    expect(calls).toEqual(['gemini-4-hydrogen', 'gemini-3.8-flash']);
    expect(delays).toEqual([]); // quota errors cascade immediately, no backoff
    expect(await cache.get(modelUsageKey('gemini-4-hydrogen'))).toBe(String(MODEL_RATE_LIMITS['gemini-4-hydrogen'].rpd));
    expect(await cache.get(modelUsageKey('gemini-3.8-flash'))).toBe('1');

    calls.length = 0;
    const second = await withModelCascade(
      ADVANCED_MODEL_CHAIN,
      async (model) => {
        calls.push(model);
        return `ok:${model}`;
      },
      { cache, sleep: async () => {} },
    );
    expect(second.modelUsed).toBe('gemini-3.8-flash');
    expect(calls).toEqual(['gemini-3.8-flash']); // hydrogen skipped via KV counter
  });

  it('backs off exponentially on rate/burst 429s before succeeding on the same model', async () => {
    const delays: number[] = [];
    const cache = new InMemoryCacheStore();
    let attempts = 0;
    const { result, modelUsed } = await withModelCascade(
      ['gemini-4-hydrogen'],
      async () => {
        attempts += 1;
        if (attempts < 3) throw rateError();
        return 'ok';
      },
      { cache, sleep: async (ms) => { delays.push(ms); }, baseBackoffMs: 1000 },
    );
    expect(result).toBe('ok');
    expect(modelUsed).toBe('gemini-4-hydrogen');
    expect(attempts).toBe(3);
    // Backoff sleeps interleaved with pacing sleeps (~13.2s) before retries.
    expect(delays).toHaveLength(4);
    expect(delays[0]).toBeGreaterThanOrEqual(1000);
    expect(delays[1]).toBeGreaterThanOrEqual(12000);
    // Every attempt counts against the daily quota, not only successes.
    expect(await cache.get(modelUsageKey('gemini-4-hydrogen'))).toBe('3');
  });

  it('does not cascade on persistent per-minute rate limits (only daily quota descends)', async () => {
    const calls: string[] = [];
    await expect(
      withModelCascade(
        ['gemini-4-hydrogen', 'gemini-3.8-flash'],
        async (model) => {
          calls.push(model);
          throw rateError();
        },
        { cache: new InMemoryCacheStore(), sleep: async () => {}, rateRetries: 1 },
      ),
    ).rejects.toBeInstanceOf(GeminiRateLimitedError);
    expect(calls).toEqual(['gemini-4-hydrogen', 'gemini-4-hydrogen']);
  });

  it('paces consecutive attempts for the same model by at least the RPM-derived interval', async () => {
    const cache = new InMemoryCacheStore();
    const delays: number[] = [];
    const options = { cache, sleep: async (ms: number) => { delays.push(ms); } };

    await withModelCascade(['gemini-4-hydrogen'], async () => 'a', options);
    await withModelCascade(['gemini-4-hydrogen'], async () => 'b', options);

    expect(delays).toHaveLength(1);
    expect(delays[0]).toBeGreaterThanOrEqual(12000);
    expect(delays[0]).toBeLessThanOrEqual(modelPacingIntervalMs('gemini-4-hydrogen'));
    expect(await cache.get(modelUsageKey('gemini-4-hydrogen'))).toBe('2');
  });

  it('throws GeminiQuotaExhaustedError when every chain model is spent', async () => {
    await expect(
      withModelCascade(
        ['gemini-3.5-flash-lite'],
        async () => { throw quotaError(); },
        { cache: new InMemoryCacheStore(), sleep: async () => {} },
      ),
    ).rejects.toBeInstanceOf(GeminiQuotaExhaustedError);
  });

  it('keys daily counters by Pacific date', () => {
    expect(pacificDateKey(new Date('2026-12-06T12:00:00Z'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(modelUsageKey('gemini-4-hydrogen', new Date('2026-12-06T12:00:00Z'))).toBe(
      `gemini:model:gemini-4-hydrogen:${pacificDateKey(new Date('2026-12-06T12:00:00Z'))}`,
    );
  });

  it('runs Value-Trap analysis on 3.8 Flash after hydrogen quota, recording real provenance', async () => {
    const sec = SEED_SECURITIES.find((s) => s.id === 'sec-shel') ?? SEED_SECURITIES[0];
    const validOutput = JSON.stringify({
      thesisStatus: 'intact',
      bullCaseSummary: 'Mock bull case grounded in cash flow.',
      bearCaseAndTrapRisks: ['Mock risk'],
      capitalAllocationScore: 'strong',
      keyCatalystsNext12m: ['Buyback execution'],
      missingContextFlags: [],
      citations: [],
    });
    const create = vi.fn(async ({ model }: { model: string }) => {
      if (model === 'gemini-4-hydrogen') throw quotaError();
      return { output_text: validOutput };
    });
    const mockClients = {
      isLive: true,
      v1beta: {} as GeminiClients['v1beta'],
      v1: { interactions: { create } },
    } as unknown as GeminiClients;

    const cache = new InMemoryCacheStore();
    const report = await analyzeValueTrap(sec, ['https://www.sec.gov/edgar/'], mockClients, cache);
    expect(report.thesisStatus).toBe('intact');
    expect(report.aiProvenance.modelId).toBe('gemini-3.8-flash');
    expect(create.mock.calls.map((c) => c[0].model)).toEqual(['gemini-4-hydrogen', 'gemini-3.8-flash']);
  });

  it('bounds a hanging cascade with withDeadline instead of waiting forever', async () => {
    await expect(withDeadline(Promise.resolve('done'), 1_000, 'fast task')).resolves.toBe('done');
    const never = new Promise<string>(() => {});
    await expect(withDeadline(never, 5, 'hung task')).rejects.toThrow(/hung task exceeded 5ms deadline/);
  });

  it('enforces GEMINI_ENABLED=false kill-switch and keeps Batch dry-run disabled', async () => {
    expect(isGeminiEnabled({ GEMINI_ENABLED: 'false' })).toBe(false);
    expect(getGeminiMode({ GEMINI_ENABLED: 'false', GEMINI_API_KEY: 'dummy-key' })).toBe('disabled');
    expect(createGeminiClients('dummy-key', false)).toBeNull();

    const batch = new GeminiBatchOrchestrator(false, 'dummy-key');
    const sub = await batch.submitTriageBatch([
      { id: 'b1', headline: 'Shell buyback', shortSnippet: 'Buyback', language: 'en', canonicalUrl: 'https://example.com/1' },
    ]);
    expect(sub.status).toBe('disabled_dry_run');
  });

  it('runs triage through the Batch API JSONL submission, parses inline rows, and records model usage', async () => {
    const validTriage = {
      englishHeadline: 'Shell announces buyback',
      catalystType: 'buyback',
      sentimentScore: 0.7,
      fundamentalImpact: 'positive',
      aiSummaryBullets: ['Shell commenced a buyback.'],
      valueFactorAffected: 'shareholder_yield',
    };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.method).toBe('POST');
      const body = JSON.parse(String(init?.body)) as {
        batch: { input_config: { jsonl: string } };
      };
      expect(body.batch.input_config.jsonl).toContain('gemini-3.5-flash-lite');
      expect(body.batch.input_config.jsonl).toContain('"key":"b1"');
      return new Response(
        JSON.stringify({
          name: 'batches/inline-1',
          done: true,
          inlinedResponses: [
            { metadata: { key: 'b1' }, response: { text: JSON.stringify(validTriage) } },
          ],
        }),
        { status: 200 },
      );
    });
    const cache = new InMemoryCacheStore();
    const batch = new GeminiBatchOrchestrator(true, 'dummy-key', fetchMock as unknown as typeof fetch);
    const result = await batch.runTriageBatch(
      [
        { id: 'b1', headline: 'Shell buyback', shortSnippet: 'Buyback', language: 'en', canonicalUrl: 'https://example.com/1' },
      ],
      { cache },
    );
    expect(result.status).toBe('completed');
    expect(result.outputs.get('b1')?.catalystType).toBe('buyback');
    expect(result.outputs.size).toBe(1);
    expect(await cache.get(modelUsageKey('gemini-3.5-flash-lite'))).toBe('1');
  });

  it('polls an async Batch API job until results arrive and falls back when submission or polling fails', async () => {
    const validTriage = {
      englishHeadline: 'Toyota buyback',
      catalystType: 'buyback',
      sentimentScore: 0.6,
      fundamentalImpact: 'positive',
      aiSummaryBullets: ['Toyota repurchased shares.'],
      valueFactorAffected: 'shareholder_yield',
    };
    const pollFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ name: 'batches/async-1', done: false }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          done: true,
          outputJsonl: JSON.stringify({ key: 'p1', response: { text: JSON.stringify(validTriage) } }),
        }),
        { status: 200 },
      );
    });
    const cache = new InMemoryCacheStore();
    const pollingBatch = new GeminiBatchOrchestrator(true, 'dummy-key', pollFetch as unknown as typeof fetch);
    const polled = await pollingBatch.runTriageBatch(
      [{ id: 'p1', headline: 'Toyota buyback', shortSnippet: 'Buyback', language: 'ja', canonicalUrl: 'https://example.com/p1' }],
      { cache, pollIntervalMs: 1, sleep: async () => {}, deadlineMs: 1_000 },
    );
    expect(polled.status).toBe('completed');
    expect(polled.outputs.get('p1')?.catalystType).toBe('buyback');
    expect(pollFetch).toHaveBeenCalledTimes(2);

    const failingBatch = new GeminiBatchOrchestrator(
      true,
      'dummy-key',
      vi.fn(async () => new Response('upstream error', { status: 500 })) as unknown as typeof fetch,
    );
    const failed = await failingBatch.runTriageBatch(
      [{ id: 'f1', headline: 'Fail', shortSnippet: 'Fail', language: 'en', canonicalUrl: 'https://example.com/f1' }],
      { cache },
    );
    expect(failed.status).toBe('fallback');
    expect(failed.outputs.size).toBe(0);
    expect(failed.errors.length).toBeGreaterThan(0);
  });

  it('returns fallback when an async Batch API job never completes before its deadline', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ name: 'batches/slow-1', done: false }), { status: 200 });
      }
      return new Response(JSON.stringify({ done: false }), { status: 200 });
    });
    const batch = new GeminiBatchOrchestrator(true, 'dummy-key', fetchMock as unknown as typeof fetch);
    const result = await batch.runTriageBatch(
      [{ id: 's1', headline: 'Slow', shortSnippet: 'Slow', language: 'en', canonicalUrl: 'https://example.com/s1' }],
      { pollIntervalMs: 2, deadlineMs: 20 },
    );
    expect(result.status).toBe('fallback');
    expect(result.outputs.size).toBe(0);
  });

  it('serializes concurrent same-model attempts behind the per-model pacing mutex while overlapping outbound API calls', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:00Z') });
    try {
      const cache = new InMemoryCacheStore();
      const intervalMs = modelPacingIntervalMs('gemini-4-hydrogen');
      const startTimes: number[] = [];
      let inFlight = 0;
      let maxInFlight = 0;

      const tasks = Array.from({ length: 4 }, (_, idx) =>
        withModelCascade(
          ['gemini-4-hydrogen'],
          async () => {
            startTimes.push(Date.now());
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            await new Promise<void>((resolve) => setTimeout(resolve, 20_000));
            inFlight -= 1;
            return `ok-${idx}`;
          },
          { cache },
        ),
      );

      const allPromise = Promise.all(tasks);
      await vi.runAllTimersAsync();
      const results = await allPromise;

      expect(results.map((r) => r.result)).toEqual(['ok-0', 'ok-1', 'ok-2', 'ok-3']);
      expect(startTimes).toHaveLength(4);
      for (let i = 1; i < startTimes.length; i += 1) {
        expect(startTimes[i] - startTimes[i - 1]).toBeGreaterThanOrEqual(intervalMs);
      }
      // Mutex must be released before awaiting the outbound API call so 20s calls overlap.
      expect(maxInFlight).toBeGreaterThanOrEqual(2);
      expect(await cache.get(modelUsageKey('gemini-4-hydrogen'))).toBe('4');
    } finally {
      vi.useRealTimers();
    }
  });

  it('overlaps concurrent calls targeting independent models without blocking one another', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:00Z') });
    try {
      const cache = new InMemoryCacheStore();
      const activeModels = new Set<string>();
      let maxSimultaneousModels = 0;
      const startTimes: Record<string, number> = {};

      const models = ['gemini-decision-1', 'gemini-3.5-flash-lite', 'gemini-embedding-2'] as const;
      const tasks = models.map((model) =>
        withModelCascade(
          [model],
          async (m) => {
            startTimes[m] = Date.now();
            activeModels.add(m);
            maxSimultaneousModels = Math.max(maxSimultaneousModels, activeModels.size);
            await new Promise<void>((resolve) => setTimeout(resolve, 10_000));
            activeModels.delete(m);
            return m;
          },
          { cache },
        ),
      );

      const allPromise = Promise.all(tasks);
      await vi.runAllTimersAsync();
      await allPromise;

      expect(maxSimultaneousModels).toBe(3);
      expect(startTimes['gemini-decision-1']).toBe(startTimes['gemini-3.5-flash-lite']);
      expect(startTimes['gemini-3.5-flash-lite']).toBe(startTimes['gemini-embedding-2']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('pins exhausted model immediately under concurrency so waiting callers cascade cleanly', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:00Z') });
    try {
      const cache = new InMemoryCacheStore();
      const hydrogenCalls: number[] = [];
      const flash38Calls: number[] = [];

      const tasks = Array.from({ length: 3 }, (_, idx) =>
        withModelCascade(
          ADVANCED_MODEL_CHAIN,
          async (model) => {
            if (model === 'gemini-4-hydrogen') {
              hydrogenCalls.push(idx);
              throw quotaError();
            }
            flash38Calls.push(idx);
            return `ok:${model}:${idx}`;
          },
          { cache },
        ),
      );

      const allPromise = Promise.all(tasks);
      await vi.runAllTimersAsync();
      const results = await allPromise;

      expect(results.every((r) => r.modelUsed === 'gemini-3.8-flash')).toBe(true);
      // Only the first caller hits hydrogen before it is pinned exhausted in memory + KV.
      expect(hydrogenCalls).toHaveLength(1);
      expect(flash38Calls).toHaveLength(3);
      expect(await cache.get(modelUsageKey('gemini-4-hydrogen'))).toBe(String(MODEL_RATE_LIMITS['gemini-4-hydrogen'].rpd));
      expect(await cache.get(modelUsageKey('gemini-3.8-flash'))).toBe('3');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Batch embedding + SHA-256 KV cache (Track perf)', () => {
  it('embeds 25 unique texts in 2 batch API calls and serves repeats from cache without API calls', async () => {
    const embedContent = vi.fn(async (params: { contents: string[] }) => ({
      embeddings: params.contents.map((text, idx) => ({ values: [text.length, idx + 1, 0.5] })),
    }));
    const mockClients = {
      isLive: true,
      v1: { models: { embedContent } } as unknown as GeminiClients['v1'],
      v1beta: {} as GeminiClients['v1beta'],
    } as GeminiClients;
    const cache = new InMemoryCacheStore();
    const texts = Array.from({ length: 25 }, (_, i) => `batch-embed-cache-test-headline-${i} catalyst`);

    const first = await embedTexts(texts, mockClients, cache);
    expect(first).toHaveLength(25);
    expect(first[0][0]).toBe(texts[0].length);
    expect(first[24][0]).toBe(texts[24].length);
    expect(embedContent).toHaveBeenCalledTimes(2);

    embedContent.mockClear();
    const second = await embedTexts([...texts].reverse(), mockClients, cache);
    expect(second).toHaveLength(25);
    expect(second[0][0]).toBe(texts[24].length);
    expect(embedContent).not.toHaveBeenCalled();
  });

  it('degrades batch failure to deterministic hash vectors of correct length', async () => {
    const embedContent = vi.fn().mockRejectedValue(new Error('backend unavailable'));
    const mockClients = {
      isLive: true,
      v1: { models: { embedContent } } as unknown as GeminiClients['v1'],
      v1beta: {} as GeminiClients['v1beta'],
    } as GeminiClients;
    const result = await embedTexts(['fallback vector unique alpha', 'fallback vector unique beta'], mockClients, null);
    expect(result).toHaveLength(2);
    expect(result[0]).toHaveLength(32);
    expect(result[0]).not.toEqual(result[1]);
  });
});
