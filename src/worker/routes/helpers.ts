import { Hono, type Context } from 'hono';
import type { Env } from '../env';
import { createRepositoryPorts, type RepositoryPorts } from '../db/repositories';
import { createCacheStore, type CacheStore } from '../lib/cache';

/** Shared app/context types for route registration modules. */
export type ApiApp = Hono<{ Bindings: Env }>;
export type ApiContext = Context<{ Bindings: Env }>;

/** Per-request domain repository ports bound to the ambient D1 binding (or in-memory seed). */
export function portsOf(c: ApiContext): RepositoryPorts {
  return createRepositoryPorts(c.env?.DB, c.env);
}

/** Per-request cache bound to the ambient KV binding (or in-memory). */
export function cacheOf(c: ApiContext): CacheStore {
  return createCacheStore(c.env?.VALUE_PRISM_KV);
}
