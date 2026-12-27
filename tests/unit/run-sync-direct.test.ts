import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SyncRunRecord, SyncStage } from '@/shared/types';
import { ALL_SYNC_STAGES, type runDailyUniverseSync } from '@/worker/services/sync/pipeline';

const { mockRunDailyUniverseSync, mockInvalidateHttpCaches } = vi.hoisted(() => ({
  mockRunDailyUniverseSync: vi.fn<(options: Parameters<typeof runDailyUniverseSync>[0]) => Promise<SyncRunRecord>>(),
  mockInvalidateHttpCaches: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

vi.mock('../../src/worker/services/sync/pipeline', async () => {
  const actual = await vi.importActual<typeof import('../../src/worker/services/sync/pipeline')>(
    '../../src/worker/services/sync/pipeline',
  );
  return {
    ...actual,
    runDailyUniverseSync: mockRunDailyUniverseSync,
  };
});

vi.mock('../../src/worker/middleware/cache', async () => {
  const actual = await vi.importActual<typeof import('../../src/worker/middleware/cache')>(
    '../../src/worker/middleware/cache',
  );
  return {
    ...actual,
    invalidateHttpCaches: mockInvalidateHttpCaches,
  };
});

import { main } from '../../scripts/run-sync-direct';

function buildSyncRecord(
  status: SyncRunRecord['status'],
  failedStages: SyncStage[] = [],
): SyncRunRecord {
  const failed = new Set(failedStages);
  return {
    id: 'sync-test-run',
    triggerSource: 'github_actions',
    status,
    startedAt: '2026-12-21T06:00:00.000Z',
    completedAt: '2026-12-21T06:01:00.000Z',
    fxUpdated: 14,
    quotesUpdated: 50,
    newsIngested: 4,
    newsGatedOut: 1,
    newsClustersUpserted: 1,
    filingsUpserted: 2,
    briefingsUpdated: 1,
    reportsRefreshed: 2,
    allowlistRejected: 0,
    stepSummary: ALL_SYNC_STAGES.map((stage) => ({
      stage,
      status: failed.has(stage) ? 'error' : 'ok',
      count: failed.has(stage) ? 0 : 1,
      detail: failed.has(stage) ? 'upstream failure' : 'ok',
      durationMs: 10,
    })),
  };
}

describe('run-sync-direct main exit codes and single-run orchestration', () => {
  const originalAccountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const originalApiToken = process.env.CLOUDFLARE_API_TOKEN;

  afterEach(() => {
    vi.clearAllMocks();
    if (originalAccountId === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = originalAccountId;
    if (originalApiToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN;
    else process.env.CLOUDFLARE_API_TOKEN = originalApiToken;
  });

  it('returns exit code 1 when one of seven stages fails (status=partial) while running all stages and purging cache once', async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = 'acc-123';
    process.env.CLOUDFLARE_API_TOKEN = 'tok-456';

    mockRunDailyUniverseSync.mockResolvedValueOnce(buildSyncRecord('partial', ['quotes']));

    const stagesArg = ALL_SYNC_STAGES.join(',');
    const exitCode = await main(['--stages', stagesArg, '--max-quote-credits', '7']);

    expect(exitCode).toBe(1);
    expect(mockRunDailyUniverseSync).toHaveBeenCalledTimes(1);
    expect(mockRunDailyUniverseSync.mock.calls[0][0].stages).toEqual(ALL_SYNC_STAGES);
    expect(mockInvalidateHttpCaches).toHaveBeenCalledTimes(1);
  });

  it('returns exit code 0 when all seven stages succeed (status=completed)', async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = 'acc-123';
    process.env.CLOUDFLARE_API_TOKEN = 'tok-456';

    mockRunDailyUniverseSync.mockResolvedValueOnce(buildSyncRecord('completed'));

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    let exitCode: number;
    try {
      exitCode = await main(['--stages', ALL_SYNC_STAGES.join(',')]);
    } finally {
      logSpy.mockRestore();
    }

    expect(exitCode).toBe(0);
    expect(mockRunDailyUniverseSync).toHaveBeenCalledTimes(1);
    expect(mockRunDailyUniverseSync.mock.calls[0][0].cacheOverride).toBeDefined();
    expect(mockInvalidateHttpCaches).toHaveBeenCalledTimes(1);
  });

  it('returns exit code 1 when all stages fail (status=failed)', async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = 'acc-123';
    process.env.CLOUDFLARE_API_TOKEN = 'tok-456';

    mockRunDailyUniverseSync.mockResolvedValueOnce(buildSyncRecord('failed', [...ALL_SYNC_STAGES]));

    const exitCode = await main(['--stages', ALL_SYNC_STAGES.join(',')]);

    expect(exitCode).toBe(1);
    expect(mockInvalidateHttpCaches).toHaveBeenCalledTimes(1);
  });
});
