/**
 * Cloudflare D1/KV binding adapters backed by the Cloudflare REST API.
 *
 * The daily sync pipeline (src/worker/services/sync/pipeline.ts) was written
 * against Workers bindings. GitHub Actions now runs that same pipeline on a
 * Node runner, so this module provides drop-in D1Database/KVNamespace-shaped
 * adapters that talk directly to Cloudflare storage:
 *   POST /accounts/{id}/d1/database/{db}/query        ({sql, params} | {batch})
 *   GET|PUT|DELETE /accounts/{id}/storage/kv/namespaces/{ns}/values/{key}
 *   POST /accounts/{id}/storage/kv/namespaces/{ns}/bulk/delete
 *   GET  /accounts/{id}/storage/kv/namespaces/{ns}/keys
 * Equivalent to driving `wrangler d1 execute` / `wrangler kv key put` per
 * statement, without spawning a CLI process per query. Only the binding
 * surface the repository/cache layers actually use is implemented
 * (prepare/bind/all/first/run/batch for D1; get/put/delete/deleteBulk/list for KV).
 */

export interface CfRestConfig {
  accountId: string;
  apiToken: string;
  databaseId: string;
  kvNamespaceId: string;
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

const API_BASE = 'https://api.cloudflare.com/client/v4';
const KV_BULK_DELETE_MAX_KEYS = 10_000;
const KV_BULK_PUT_MAX_KEYS = 10_000;

export type KvRestNamespace = KVNamespace & {
  deleteBulk(keys: string[]): Promise<void>;
  putBulk(entries: Array<{ key: string; value: string; expirationTtl?: number }>): Promise<void>;
};

type D1Param = string | number | null;

interface D1QueryResult {
  success: boolean;
  results?: Array<Record<string, unknown>>;
  meta?: { changes?: number; last_row_id?: number };
  error_info?: { message?: string };
}

interface CfEnvelope<T> {
  success: boolean;
  errors?: Array<{ message?: string }>;
  result?: T;
  result_info?: { cursor?: string };
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** REST call with bounded retries on transient 429/5xx (never retries auth/4xx). */
async function cfFetch(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  what: string,
): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await sleep(500 * 2 ** (attempt - 1));
    try {
      const res = await fetchImpl(url, init);
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`Cloudflare REST ${what} failed with HTTP ${res.status}`);
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Cloudflare REST ${what} failed`);
}

class RestPreparedStatement {
  readonly sql: string;
  readonly params: D1Param[];

  constructor(
    private readonly exec: (sql: string, params: D1Param[]) => Promise<D1QueryResult>,
    sql: string,
    params: D1Param[] = [],
  ) {
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): RestPreparedStatement {
    const params = values.map((v) => {
      if (v === null || typeof v === 'string' || typeof v === 'number') return v;
      if (typeof v === 'boolean') return v ? 1 : 0;
      throw new Error(`Unsupported D1 bind parameter type: ${typeof v}`);
    });
    return new RestPreparedStatement(this.exec, this.sql, params);
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
    const out = await this.exec(this.sql, this.params);
    return { results: (out.results ?? []) as T[] };
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    const out = await this.exec(this.sql, this.params);
    const rows = (out.results ?? []) as T[];
    return rows[0] ?? null;
  }

  async run(): Promise<{ success: boolean; meta: { changes: number; last_row_id: number } }> {
    const out = await this.exec(this.sql, this.params);
    return {
      success: out.success,
      meta: {
        changes: out.meta?.changes ?? 0,
        last_row_id: out.meta?.last_row_id ?? 0,
      },
    };
  }
}

export function createD1RestAdapter(config: CfRestConfig): D1Database {
  const fetchImpl = config.fetchImpl ?? fetch;
  const url = `${API_BASE}/accounts/${config.accountId}/d1/database/${config.databaseId}/query`;
  const headers = {
    Authorization: `Bearer ${config.apiToken}`,
    'Content-Type': 'application/json',
  };

  async function postQuery(body: unknown): Promise<D1QueryResult[]> {
    const res = await cfFetch(fetchImpl, url, { method: 'POST', headers, body: JSON.stringify(body) }, 'D1 query');
    const envelope = (await res.json()) as CfEnvelope<D1QueryResult[]>;
    if (!res.ok || !envelope.success) {
      const detail = envelope.errors?.[0]?.message ?? `HTTP ${res.status}`;
      throw new Error(`Cloudflare D1 query failed: ${detail}`);
    }
    return envelope.result ?? [];
  }

  async function exec(sql: string, params: D1Param[]): Promise<D1QueryResult> {
    const [first] = await postQuery({ sql, params });
    if (!first) throw new Error('Cloudflare D1 query returned no result');
    if (!first.success) {
      throw new Error(`Cloudflare D1 query failed: ${first.error_info?.message ?? 'statement error'}`);
    }
    return first;
  }

  const db = {
    prepare(sql: string): RestPreparedStatement {
      return new RestPreparedStatement(exec, sql);
    },
    async batch(statements: unknown[]): Promise<unknown[]> {
      const items = statements.map((s) => {
        if (!(s instanceof RestPreparedStatement)) {
          throw new Error('D1 batch only accepts statements prepared by this adapter');
        }
        return { sql: s.sql, params: s.params };
      });
      if (items.length === 0) return [];
      const results = await postQuery({ batch: items });
      return results.map((r) => ({
        success: r.success,
        meta: { changes: r.meta?.changes ?? 0, last_row_id: r.meta?.last_row_id ?? 0 },
      }));
    },
  };

  return db as unknown as D1Database;
}

export function createKvRestAdapter(config: CfRestConfig): KvRestNamespace {
  const fetchImpl = config.fetchImpl ?? fetch;
  const base = `${API_BASE}/accounts/${config.accountId}/storage/kv/namespaces/${config.kvNamespaceId}`;
  const auth = { Authorization: `Bearer ${config.apiToken}` };

  const kv = {
    async get(key: string): Promise<string | null> {
      const res = await cfFetch(
        fetchImpl,
        `${base}/values/${encodeURIComponent(key)}`,
        { method: 'GET', headers: auth },
        'KV get',
      );
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Cloudflare KV get failed with HTTP ${res.status}`);
      return res.text();
    },

    async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
      const ttl = options?.expirationTtl ? Math.max(60, Math.floor(options.expirationTtl)) : undefined;
      const url = `${base}/values/${encodeURIComponent(key)}${ttl ? `?expiration_ttl=${ttl}` : ''}`;
      const res = await cfFetch(
        fetchImpl,
        url,
        { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/octet-stream' }, body: value },
        'KV put',
      );
      if (!res.ok) throw new Error(`Cloudflare KV put failed with HTTP ${res.status}`);
    },

    async putBulk(entries: Array<{ key: string; value: string; expirationTtl?: number }>): Promise<void> {
      if (entries.length === 0) return;
      const headers = { ...auth, 'Content-Type': 'application/json' };
      for (let i = 0; i < entries.length; i += KV_BULK_PUT_MAX_KEYS) {
        const chunk = entries.slice(i, i + KV_BULK_PUT_MAX_KEYS).map((entry) => ({
          key: entry.key,
          value: entry.value,
          ...(entry.expirationTtl ? { expiration_ttl: Math.max(60, Math.floor(entry.expirationTtl)) } : {}),
        }));
        const res = await cfFetch(
          fetchImpl,
          `${base}/bulk`,
          { method: 'PUT', headers, body: JSON.stringify(chunk) },
          'KV bulk put',
        );
        let envelope: CfEnvelope<{ successful_key_count?: number; unsuccessful_keys?: string[] }> | undefined;
        try {
          envelope = (await res.json()) as CfEnvelope<{
            successful_key_count?: number;
            unsuccessful_keys?: string[];
          }>;
        } catch {
          envelope = undefined;
        }
        if (!res.ok || !envelope?.success) {
          const detail = envelope?.errors?.[0]?.message ?? `HTTP ${res.status}`;
          throw new Error(`Cloudflare KV bulk put failed: ${detail}`);
        }
        const unsuccessful = envelope.result?.unsuccessful_keys;
        if (Array.isArray(unsuccessful) && unsuccessful.length > 0) {
          throw new Error(
            `Cloudflare KV bulk put failed for ${unsuccessful.length} key(s): ${unsuccessful.slice(0, 5).join(', ')}`,
          );
        }
      }
    },

    async delete(key: string): Promise<void> {
      const res = await cfFetch(
        fetchImpl,
        `${base}/values/${encodeURIComponent(key)}`,
        { method: 'DELETE', headers: auth },
        'KV delete',
      );
      if (!res.ok && res.status !== 404) throw new Error(`Cloudflare KV delete failed with HTTP ${res.status}`);
    },

    async deleteBulk(keys: string[]): Promise<void> {
      if (keys.length === 0) return;
      const headers = { ...auth, 'Content-Type': 'application/json' };
      for (let i = 0; i < keys.length; i += KV_BULK_DELETE_MAX_KEYS) {
        const chunk = keys.slice(i, i + KV_BULK_DELETE_MAX_KEYS);
        const res = await cfFetch(
          fetchImpl,
          `${base}/bulk/delete`,
          { method: 'POST', headers, body: JSON.stringify(chunk) },
          'KV bulk delete',
        );
        let envelope: CfEnvelope<{ successful_key_count?: number; unsuccessful_keys?: string[] }> | undefined;
        try {
          envelope = (await res.json()) as CfEnvelope<{
            successful_key_count?: number;
            unsuccessful_keys?: string[];
          }>;
        } catch {
          envelope = undefined;
        }
        if (!res.ok || !envelope?.success) {
          const detail = envelope?.errors?.[0]?.message ?? `HTTP ${res.status}`;
          throw new Error(`Cloudflare KV bulk delete failed: ${detail}`);
        }
        const unsuccessful = envelope.result?.unsuccessful_keys;
        if (Array.isArray(unsuccessful) && unsuccessful.length > 0) {
          throw new Error(
            `Cloudflare KV bulk delete failed for ${unsuccessful.length} key(s): ${unsuccessful.slice(0, 5).join(', ')}`,
          );
        }
      }
    },

    async list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{
      keys: Array<{ name: string }>;
      list_complete: boolean;
      cursor: string;
    }> {
      const params = new URLSearchParams();
      if (options?.prefix) params.set('prefix', options.prefix);
      if (options?.cursor) params.set('cursor', options.cursor);
      params.set('limit', String(options?.limit ?? 1000));
      const res = await cfFetch(fetchImpl, `${base}/keys?${params.toString()}`, { method: 'GET', headers: auth }, 'KV list');
      if (!res.ok) throw new Error(`Cloudflare KV list failed with HTTP ${res.status}`);
      const envelope = (await res.json()) as CfEnvelope<Array<{ name: string }>>;
      if (!envelope.success) {
        throw new Error(`Cloudflare KV list failed: ${envelope.errors?.[0]?.message ?? 'unknown error'}`);
      }
      const cursor = envelope.result_info?.cursor ?? '';
      return {
        keys: envelope.result ?? [],
        list_complete: !cursor,
        cursor,
      };
    },
  };

  return kv as unknown as KvRestNamespace;
}
