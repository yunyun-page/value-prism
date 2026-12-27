import { EMBEDDING_MODEL } from '@/shared/model-policy';
import type { CacheStore } from '@/worker/lib/cache';
import { validateModel, withModelCascade, type GeminiClients } from './client';

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

const EMBEDDING_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const EMBEDDING_BATCH_SIZE = 20;
const MAX_MEMO_EMBEDDINGS = 512;
const memoEmbeddings = new Map<string, number[]>();

export function clearMemoizedEmbeddings(): void {
  memoEmbeddings.clear();
}

function rememberEmbedding(hash: string, vector: number[]): void {
  if (memoEmbeddings.size >= MAX_MEMO_EMBEDDINGS) {
    const oldest = memoEmbeddings.keys().next().value;
    if (oldest !== undefined) memoEmbeddings.delete(oldest);
  }
  memoEmbeddings.set(hash, vector);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function hashFallbackVector(text: string): number[] {
  const vec = new Array<number>(32).fill(0);
  const tokens = text.toLowerCase().split(/\W+/).filter(Boolean);
  for (const tok of tokens) {
    let h = 0;
    for (let i = 0; i < tok.length; i += 1) h = (h * 31 + tok.charCodeAt(i)) >>> 0;
    vec[h % 32] += 1;
  }
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

/**
 * Tier 4: Generates dense semantic embeddings using gemini-embedding-2.
 * Uses SHA-256 KV caching + multi-text batchEmbedContents calls so N texts take
 * ceil(uniqueUncached / 20) API calls (and pacing slots) instead of N.
 */
export async function embedTexts(
  texts: readonly string[],
  clients: GeminiClients | null,
  cache?: CacheStore | null,
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const model = validateModel(EMBEDDING_MODEL);
  const hashes = await Promise.all(texts.map((t) => sha256Hex(t)));
  const results: Array<number[] | null> = hashes.map((h) => memoEmbeddings.get(h) ?? null);

  if (cache) {
    await Promise.all(
      hashes.map(async (hash, i) => {
        if (results[i] !== null) return;
        try {
          const cached = await cache.get(`gemini:emb:v1:${hash}`);
          if (cached) {
            const parsed = JSON.parse(cached) as number[];
            if (Array.isArray(parsed) && parsed.length > 0) {
              results[i] = parsed;
              rememberEmbedding(hash, parsed);
            }
          }
        } catch {
          // Cache read failure: treat as miss and compute below.
        }
      }),
    );
  }

  const uncachedByHash = new Map<string, { index: number; text: string }>();
  hashes.forEach((hash, i) => {
    if (results[i] === null && !uncachedByHash.has(hash)) {
      uncachedByHash.set(hash, { index: i, text: texts[i] });
    }
  });

  const computedByHash = new Map<string, number[]>();
  const pendingHashes = Array.from(uncachedByHash.keys());
  for (let offset = 0; offset < pendingHashes.length; offset += EMBEDDING_BATCH_SIZE) {
    const batchHashes = pendingHashes.slice(offset, offset + EMBEDDING_BATCH_SIZE);
    const batchTexts = batchHashes.map((h) => uncachedByHash.get(h)!.text);
    let vectors: number[][] | null = null;

    if (clients) {
      try {
        const { result: res } = await withModelCascade(
          [model],
          async (m) => clients.v1.models.embedContent({ model: m, contents: batchTexts }),
          { cache },
        );
        const candidateVectors = (res.embeddings ?? []).map((e) => e.values);
        if (candidateVectors.every((v): v is number[] => Array.isArray(v) && v.length > 0) && candidateVectors.length === batchTexts.length) {
          vectors = candidateVectors;
        }
      } catch {
        // Quota exhausted or batch endpoint failure: hash fallback below.
      }
    }

    batchHashes.forEach((hash, j) => {
      const vector = vectors ? vectors[j] : hashFallbackVector(batchTexts[j]);
      computedByHash.set(hash, vector);
      rememberEmbedding(hash, vector);
    });
    if (vectors && cache) {
      await Promise.all(
        batchHashes.map((hash, j) =>
          cache.put(`gemini:emb:v1:${hash}`, JSON.stringify(vectors[j]), EMBEDDING_CACHE_TTL_SECONDS).catch(() => {}),
        ),
      );
    }
  }

  return hashes.map((hash, i) => results[i] ?? computedByHash.get(hash) ?? hashFallbackVector(texts[i]));
}

/**
 * Single-text convenience wrapper around `embedTexts` (KV cache aware).
 */
export async function embedText(
  text: string,
  clients: GeminiClients | null,
  cache?: CacheStore | null,
): Promise<number[]> {
  return (await embedTexts([text], clients, cache))[0];
}

export interface ClusterCandidate {
  id: string;
  publishedAtMs: number;
  embedding: number[];
}

/**
 * Merges duplicate multilingual news articles within a 48-hour rolling window
 * when cosine similarity >= 0.86 into a single NewsEventCluster.
 */
export function clusterNewsEvents(
  items: ClusterCandidate[],
  windowHours = 48,
  threshold = 0.86,
): Array<{ representativeId: string; memberIds: string[] }> {
  const sorted = [...items].sort((a, b) => a.publishedAtMs - b.publishedAtMs);
  const windowMs = windowHours * 3_600_000;
  const clusters: Array<{ representative: ClusterCandidate; memberIds: string[] }> = [];

  for (const item of sorted) {
    let matched = false;
    for (const cluster of clusters) {
      const withinWindow = Math.abs(item.publishedAtMs - cluster.representative.publishedAtMs) <= windowMs;
      if (withinWindow && cosineSimilarity(item.embedding, cluster.representative.embedding) >= threshold) {
        cluster.memberIds.push(item.id);
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({ representative: item, memberIds: [item.id] });
    }
  }

  return clusters.map((c) => ({
    representativeId: c.representative.id,
    memberIds: c.memberIds,
  }));
}
