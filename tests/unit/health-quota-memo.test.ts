import { describe, expect, it, vi } from 'vitest';
import { createApp, type Env } from '@/worker/index';

describe('GET /api/health Gemini usage summary memo', () => {
  it('deduplicates the 6 model quota KV reads for 15s while keeping live audit and non-model counters fresh', async () => {
    const store = new Map<string, string>();
    const get = vi.fn(async (key: string) => store.get(key) ?? null);
    const kv = {
      get,
      put: vi.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      delete: vi.fn(async (key: string) => {
        store.delete(key);
      }),
      list: vi.fn(async () => ({ keys: [], list_complete: true, cursor: '' })),
    };
    const app = createApp();
    const env = { VALUE_PRISM_KV: kv } as unknown as Env;

    const first = await app.request('/api/health', undefined, env);
    expect(first.status).toBe(200);
    expect(first.headers.get('x-cache')).toBeNull();
    const firstBody = (await first.json()) as { geminiUsage: Array<{ modelId: string }> };
    expect(firstBody.geminiUsage).toHaveLength(6);

    const modelKeyGetsAfterFirst = get.mock.calls.filter(([k]) => String(k).startsWith('gemini:model:')).length;
    expect(modelKeyGetsAfterFirst).toBe(6);
    get.mockClear();

    const second = await app.request('/api/health', undefined, env);
    expect(second.status).toBe(200);
    expect(second.headers.get('x-cache')).toBeNull();
    const modelKeyGetsOnSecond = get.mock.calls.filter(([k]) => String(k).startsWith('gemini:model:')).length;
    expect(modelKeyGetsOnSecond).toBe(0);
    // Non-model quota keys (market-data day/minute, marketaux) are still read live.
    expect(get.mock.calls.some(([k]) => String(k).startsWith('quota:twelvedata:'))).toBe(true);
    expect(get.mock.calls.some(([k]) => String(k).startsWith('marketaux:requests:'))).toBe(true);
  });
});
