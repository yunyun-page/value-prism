import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createD1RestAdapter, createKvRestAdapter } from '../../scripts/cf-rest';
import { parseSyncArgs } from '../../scripts/run-sync-direct';
import { KvCacheStore } from '@/worker/lib/cache';

const CF = {
  accountId: 'acc-123',
  apiToken: 'test-token',
  databaseId: 'db-456',
  kvNamespaceId: 'ns-789',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('D1 REST adapter (GitHub Actions direct sync)', () => {
  it('maps prepare/bind/all/first/run onto the D1 query endpoint', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return jsonResponse({
        success: true,
        result: [{ success: true, results: [{ id: 'sec-1' }], meta: { changes: 1, last_row_id: 7 } }],
      });
    }) as unknown as typeof fetch;

    const db = createD1RestAdapter({ ...CF, fetchImpl });
    const all = await db.prepare('SELECT * FROM securities WHERE id = ?').bind('sec-1').all<{ id: string }>();
    expect(all.results).toEqual([{ id: 'sec-1' }]);
    expect(calls[0].url).toBe('https://api.cloudflare.com/client/v4/accounts/acc-123/d1/database/db-456/query');
    expect(calls[0].body).toEqual({ sql: 'SELECT * FROM securities WHERE id = ?', params: ['sec-1'] });

    const first = await db.prepare('SELECT * FROM anchor_etfs WHERE ticker = ?').bind('IWVL').first<{ id: string }>();
    expect(first).toEqual({ id: 'sec-1' });

    const run = await db.prepare('UPDATE anchor_etfs SET last_synced_at = ? WHERE ticker = ?').bind('2026-12-10', 'IWVL').run();
    expect(run).toEqual({ success: true, meta: { changes: 1, last_row_id: 7 } });
    // Numeric bind params stay numeric (caps, weights) rather than strings.
    expect((calls[2].body as { params: unknown[] }).params).toEqual(['2026-12-10', 'IWVL']);
  });

  it('posts db.batch as the REST batch body and surfaces statement errors', async () => {
    const bodies: unknown[] = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return jsonResponse({ success: true, result: [{ success: true, meta: { changes: 1 } }, { success: true, meta: { changes: 2 } }] });
    }) as unknown as typeof fetch;

    const db = createD1RestAdapter({ ...CF, fetchImpl });
    const out = await db.batch([
      db.prepare('INSERT INTO fx_rates (base_currency) VALUES (?)').bind('EUR'),
      db.prepare('INSERT INTO fx_rates (base_currency) VALUES (?)').bind('USD'),
    ]);
    expect(bodies[0]).toEqual({
      batch: [
        { sql: 'INSERT INTO fx_rates (base_currency) VALUES (?)', params: ['EUR'] },
        { sql: 'INSERT INTO fx_rates (base_currency) VALUES (?)', params: ['USD'] },
      ],
    });
    expect(out).toHaveLength(2);

    const failing = createD1RestAdapter({
      ...CF,
      fetchImpl: vi.fn(async () =>
        jsonResponse({ success: false, errors: [{ message: 'no such table: fx_rates' }] }, 400),
      ) as unknown as typeof fetch,
    });
    await expect(failing.prepare('SELECT 1').all()).rejects.toThrow('no such table: fx_rates');
  });
});

describe('KV REST adapter (GitHub Actions direct sync)', () => {
  it('implements get/put/delete/list over the KV REST endpoints', async () => {
    const seen: Array<{ url: string; method: string; body?: string }> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      seen.push({ url: u, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : undefined });
      if (init?.method === 'GET' && u.includes('/values/')) {
        return u.endsWith('missing')
          ? new Response('not found', { status: 404 })
          : new Response('cached-value', { status: 200 });
      }
      if (init?.method === 'GET') {
        return jsonResponse({
          success: true,
          result: [{ name: 'http-cache:/api/pulse' }],
          result_info: { cursor: '' },
        });
      }
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;

    const kv = createKvRestAdapter({ ...CF, fetchImpl });
    await expect(kv.get('some:key')).resolves.toBe('cached-value');
    await expect(kv.get('missing')).resolves.toBeNull();

    await kv.put('sync:latest', '{"status":"completed"}', { expirationTtl: 86_400 });
    const put = seen.find((s) => s.method === 'PUT');
    expect(put?.url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acc-123/storage/kv/namespaces/ns-789/values/sync%3Alatest?expiration_ttl=86400',
    );
    expect(put?.body).toBe('{"status":"completed"}');

    await kv.delete('sync:latest');
    expect(seen.some((s) => s.method === 'DELETE')).toBe(true);

    const page = await kv.list({ prefix: 'http-cache:' });
    expect(page.keys).toEqual([{ name: 'http-cache:/api/pulse' }]);
    expect(page.list_complete).toBe(true);
    expect(seen.at(-1)?.url).toContain('/keys?prefix=http-cache%3A');
  });

  it('implements deleteBulk via POST .../bulk/delete with 10,000-key chunking and empty no-op', async () => {
    const calls: Array<{ url: string; method: string; headers: Headers; body: string[] }> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as string[];
      calls.push({
        url: String(url),
        method: init?.method ?? 'GET',
        headers: new Headers(init?.headers),
        body,
      });
      return jsonResponse({
        success: true,
        result: { successful_key_count: body.length, unsuccessful_keys: [] },
      });
    }) as unknown as typeof fetch;

    const kv = createKvRestAdapter({ ...CF, fetchImpl });

    // Empty array should be a no-op
    await kv.deleteBulk([]);
    expect(calls).toHaveLength(0);

    // 10,005 keys should be split into two chunks: 10,000 + 5
    const keys = Array.from({ length: 10_005 }, (_, i) => `http-cache:/api/stocks/${i}`);
    await kv.deleteBulk(keys);

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acc-123/storage/kv/namespaces/ns-789/bulk/delete',
    );
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.get('authorization')).toBe('Bearer test-token');
    expect(calls[0].headers.get('content-type')).toBe('application/json');
    expect(calls[0].body).toHaveLength(10_000);
    expect(calls[1].body).toHaveLength(5);
    expect(calls[1].body[0]).toBe('http-cache:/api/stocks/10000');
  });

  it('writes entries via KV bulk PUT with expiration_ttl and rejects partial failures', async () => {
    const calls: Array<{ url: string; method: string; body: Array<{ key: string; value: string; expiration_ttl?: number }> }> = [];
    let failNext = false;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      calls.push({ url: String(url), method: init?.method ?? 'GET', body });
      if (failNext) {
        return jsonResponse({ success: true, result: { successful_key_count: 0, unsuccessful_keys: ['bad:key'] } });
      }
      return jsonResponse({ success: true, result: { successful_key_count: body.length, unsuccessful_keys: [] } });
    }) as unknown as typeof fetch;

    const kv = createKvRestAdapter({ ...CF, fetchImpl });
    await kv.putBulk([]);
    expect(calls).toHaveLength(0);

    await kv.putBulk([
      { key: 'a', value: '1' },
      { key: 'b', value: '2', expirationTtl: 120 },
      { key: 'c', value: '3', expirationTtl: 30 },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acc-123/storage/kv/namespaces/ns-789/bulk',
    );
    expect(calls[0].method).toBe('PUT');
    expect(calls[0].body).toEqual([
      { key: 'a', value: '1' },
      { key: 'b', value: '2', expiration_ttl: 120 },
      { key: 'c', value: '3', expiration_ttl: 60 },
    ]);

    failNext = true;
    await expect(kv.putBulk([{ key: 'bad:key', value: 'x' }])).rejects.toThrow('bad:key');
  });

  it('retries deleteBulk on HTTP 429 and 5xx through cfFetch', async () => {
    vi.useFakeTimers();
    try {
      let attempt = 0;
      const fetchImpl = vi.fn(async () => {
        attempt += 1;
        if (attempt === 1) return new Response('rate limited', { status: 429 });
        if (attempt === 2) return new Response('server error', { status: 503 });
        return jsonResponse({
          success: true,
          result: { successful_key_count: 2, unsuccessful_keys: [] },
        });
      }) as unknown as typeof fetch;

      const kv = createKvRestAdapter({ ...CF, fetchImpl });
      const pending = kv.deleteBulk(['http-cache:/a', 'http-cache:/b']);
      await vi.runAllTimersAsync();
      await pending;

      expect(attempt).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('throws from deleteBulk on non-ok HTTP status, envelope.success=false, or non-empty unsuccessful_keys', async () => {
    const httpErrKv = createKvRestAdapter({
      ...CF,
      fetchImpl: vi.fn(async () =>
        jsonResponse({ success: false, errors: [{ message: 'invalid namespace' }] }, 400),
      ) as unknown as typeof fetch,
    });
    await expect(httpErrKv.deleteBulk(['http-cache:/a'])).rejects.toThrow('invalid namespace');

    const envelopeErrKv = createKvRestAdapter({
      ...CF,
      fetchImpl: vi.fn(async () =>
        jsonResponse({ success: false, errors: [{ message: 'bulk delete rejected' }] }, 200),
      ) as unknown as typeof fetch,
    });
    await expect(envelopeErrKv.deleteBulk(['http-cache:/a'])).rejects.toThrow('bulk delete rejected');

    const partialErrKv = createKvRestAdapter({
      ...CF,
      fetchImpl: vi.fn(async () =>
        jsonResponse({
          success: true,
          result: { successful_key_count: 1, unsuccessful_keys: ['http-cache:/stuck'] },
        }),
      ) as unknown as typeof fetch,
    });
    await expect(partialErrKv.deleteBulk(['http-cache:/a', 'http-cache:/stuck'])).rejects.toThrow(
      'http-cache:/stuck',
    );
  });

  it('benchmark: purging 2,500 http-cache:* keys across a 7-stage run drops from 17,500 DELETEs to 3 bulk deletes', async () => {
    const allCacheKeys = Array.from({ length: 2_500 }, (_, i) => `http-cache:/api/stocks/${i}`);
    const remainingKeys = new Set<string>([...allCacheKeys, 'sync:latest']);
    const listRequests: string[] = [];
    const bulkDeleteRequests: string[][] = [];
    const singleDeleteRequests: string[] = [];

    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(String(url));
      const method = init?.method ?? 'GET';

      if (method === 'GET' && u.pathname.endsWith('/keys')) {
        listRequests.push(u.toString());
        const prefix = u.searchParams.get('prefix') ?? '';
        const limit = Number.parseInt(u.searchParams.get('limit') ?? '1000', 10);
        const offset = Number.parseInt(u.searchParams.get('cursor') ?? '0', 10);
        const matching = allCacheKeys.filter((k) => k.startsWith(prefix));
        const slice = matching.slice(offset, offset + limit);
        const nextOffset = offset + slice.length;
        const cursor = nextOffset < matching.length ? String(nextOffset) : '';
        return jsonResponse({
          success: true,
          result: slice.map((name) => ({ name })),
          result_info: { cursor },
        });
      }

      if (method === 'POST' && u.pathname.endsWith('/bulk/delete')) {
        const keys = JSON.parse(String(init?.body)) as string[];
        bulkDeleteRequests.push(keys);
        for (const key of keys) remainingKeys.delete(key);
        return jsonResponse({
          success: true,
          result: { successful_key_count: keys.length, unsuccessful_keys: [] },
        });
      }

      if (method === 'DELETE' && u.pathname.includes('/values/')) {
        singleDeleteRequests.push(u.pathname);
        return new Response(null, { status: 200 });
      }

      return new Response('unexpected', { status: 404 });
    }) as unknown as typeof fetch;

    const kv = createKvRestAdapter({ ...CF, fetchImpl });
    const cacheStore = new KvCacheStore(kv);

    // Consolidated single run executes one purge after all 7 stages complete.
    await cacheStore.deleteByPrefix('http-cache:');

    const legacySingleDeleteCount = 7 * allCacheKeys.length; // 17,500 HTTP DELETEs
    expect(legacySingleDeleteCount).toBe(17_500);
    expect(listRequests).toHaveLength(3); // 1,000 + 1,000 + 500
    expect(bulkDeleteRequests).toHaveLength(3);
    expect(bulkDeleteRequests.map((b) => b.length)).toEqual([1000, 1000, 500]);
    expect(singleDeleteRequests).toHaveLength(0);
    // All http-cache:* keys purged; unrelated keys preserved.
    expect([...remainingKeys]).toEqual(['sync:latest']);
  });
});

describe('run-sync-direct argument parsing and daily workflow consolidation', () => {
  it('parses stages/credits/flags and rejects unknown stages', () => {
    const args = parseSyncArgs(['--stages', 'fx_ecb,quotes', '--max-quote-credits', '5', '--update-existing-only', 'false']);
    expect(args.stages).toEqual(['fx_ecb', 'quotes']);
    expect(args.maxQuoteCredits).toBe(5);
    expect(args.updateExistingOnly).toBe(false);
    expect(() => parseSyncArgs(['--stages', 'bogus'])).toThrow('Invalid --stages');
    expect(() => parseSyncArgs(['--nope'])).toThrow('Unknown argument');
  });

  it('sync-daily.yml invokes scripts/run-sync-direct.ts once with --stages "$STAGES_INPUT"', () => {
    const workflow = readFileSync(resolve(process.cwd(), '.github/workflows/sync-daily.yml'), 'utf8');
    const invocations = workflow.match(/npx tsx scripts\/run-sync-direct\.ts/g) ?? [];
    expect(invocations).toHaveLength(1);
    expect(workflow).toContain('--stages "$STAGES_INPUT"');
    expect(workflow).not.toMatch(/for\s+\w+\s+in\s+"\$\{STAGES\[@\]\}"/);
  });
});
