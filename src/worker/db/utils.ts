/**
 * Shared D1 chunking/batching helpers used by the repository, bootstrap seeding,
 * and the batch sync pipeline (Track C1). Centralizes the 50/60/500-row chunk
 * sizes so every writer respects SQLite's bound-parameter and statement limits.
 */
export const D1_MAX_BIND_PARAMS = 100;

/** Splits an array into fixed-size chunks (empty input yields no chunks). */
export function chunkItems<T>(items: readonly T[], size: number): T[][] {
  const chunkSize = Math.max(1, Math.floor(size));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/** Returns a comma-separated list of `?` placeholders for an IN (...) clause. */
export function sqlPlaceholders(count: number): string {
  return Array.from({ length: Math.max(0, count) }, () => '?').join(',');
}

/** Executes prepared statements in bounded `db.batch()` calls (default 50 per batch). */
export async function runBatchedStatements(
  db: D1Database,
  statements: readonly D1PreparedStatement[],
  chunkSize = 50,
): Promise<void> {
  for (const chunk of chunkItems(statements, chunkSize)) {
    await db.batch(chunk);
  }
}

/** Escapes SQL LIKE wildcards (`%`, `_`, `\`) for use with `ESCAPE '\'`. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

let seedDataPromise: Promise<typeof import('./seedData')> | null = null;

/** Lazily loads the seed dataset module (cached across calls, reset on failure). */
export function loadSeedData(): Promise<typeof import('./seedData')> {
  if (!seedDataPromise) {
    seedDataPromise = import('./seedData').catch((err) => {
      seedDataPromise = null;
      throw err;
    });
  }
  return seedDataPromise;
}
