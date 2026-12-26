import type { RepositoryPorts } from '../ports';
import { ValuePrismRepository } from '../repository';

/**
 * Builds domain-scoped repository ports over a single `ValuePrismRepository`
 * instance (shared D1 binding + per-isolate readiness memoization). Routes call
 * `portsOf(c)` and depend only on the narrow port they need (Track C1).
 */
export function createRepositoryPorts(
  db?: D1Database,
  env?: { ENVIRONMENT?: string },
): RepositoryPorts {
  const repo = new ValuePrismRepository(db, env);
  return {
    securities: repo,
    holdings: repo,
    news: repo,
    filings: repo,
    research: repo,
    users: repo,
    sync: repo,
  };
}

export type {
  BatchRepositoryPort,
  FilingsRepositoryPort,
  HoldingsRepositoryPort,
  NewsRepositoryPort,
  RepositoryPort,
  RepositoryPorts,
  ResearchRepositoryPort,
  SecuritiesRepositoryPort,
  SyncRepositoryPort,
  UsersRepositoryPort,
} from '../ports';
