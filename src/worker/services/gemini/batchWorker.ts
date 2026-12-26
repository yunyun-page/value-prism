import { buildTriageBatchJsonl, TriageOutputSchema, type TriageInputItem, type TriageOutput } from './triage';
import { recordModelUsage, validateModel } from './client';
import type { CacheStore } from '@/worker/lib/cache';

export interface BatchJobSubmission {
  jobId: string;
  modelId: 'gemini-3.5-flash-lite';
  itemCount: number;
  status: 'disabled_dry_run' | 'submitted' | 'completed';
  jsonlPayload: string;
  /** Inline parsed rows when the Batch API response returns results immediately. */
  rows?: BatchParsedRow[];
}

export interface BatchParsedRow {
  key: string;
  output?: TriageOutput;
  error?: string;
}

export interface TriageBatchRunOptions {
  cache?: CacheStore | null;
  deadlineMs?: number;
  pollIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface TriageBatchRunResult {
  status: 'disabled_dry_run' | 'completed' | 'fallback';
  modelId: 'gemini-3.5-flash-lite';
  itemCount: number;
  outputs: Map<string, TriageOutput>;
  errors: string[];
}

const DEFAULT_BATCH_POLL_INTERVAL_MS = 2_000;
const DEFAULT_BATCH_DEADLINE_MS = 90_000;

function parseInlineRow(entry: unknown): BatchParsedRow | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const rec = entry as Record<string, unknown>;
  const metadata = (rec.metadata ?? {}) as Record<string, unknown>;
  const key = String(metadata.key ?? rec.key ?? '');
  if (!key) return null;
  if (typeof rec.error === 'string') {
    return { key, error: rec.error };
  }
  const response = rec.response as Record<string, unknown> | undefined;
  const text =
    typeof response?.text === 'string'
      ? response.text
      : typeof response?.output === 'string'
        ? response.output
        : undefined;
  if (typeof text !== 'string') {
    return { key, error: 'Missing batch response text' };
  }
  try {
    return { key, output: TriageOutputSchema.parse(JSON.parse(text)) };
  } catch (err) {
    return { key, error: err instanceof Error ? err.message : 'Batch parse error' };
  }
}

function extractInlineRows(payload: Record<string, unknown>): BatchParsedRow[] | null {
  const fromArray = (value: unknown): BatchParsedRow[] | null => {
    if (!Array.isArray(value)) return null;
    return value.map(parseInlineRow).filter((row): row is BatchParsedRow => row !== null);
  };

  const response = payload.response as Record<string, unknown> | undefined;
  const batch = payload.batch as Record<string, unknown> | undefined;
  const candidates: unknown[] = [
    payload.inlinedResponses,
    response?.inlinedResponses,
    batch?.responses,
    response?.responses,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      const rows = fromArray(candidate);
      if (rows && rows.length > 0) return rows;
    } else if (candidate && typeof candidate === 'object') {
      const rows = fromArray((candidate as Record<string, unknown>).inlinedResponses);
      if (rows && rows.length > 0) return rows;
    }
  }
  return null;
}

/**
 * Gemini 50%-Discounted Batch API Orchestrator for scheduled multilingual news triage.
 * Strictly respects GEMINI_ENABLED=false kill-switch — never submits external jobs when disabled.
 */
export class GeminiBatchOrchestrator {
  constructor(
    private readonly geminiEnabled: boolean,
    private readonly apiKey?: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async submitTriageBatch(items: TriageInputItem[]): Promise<BatchJobSubmission> {
    const modelId = validateModel('gemini-3.5-flash-lite');
    const jsonlPayload = buildTriageBatchJsonl(items);

    if (!this.geminiEnabled || !this.apiKey) {
      return {
        jobId: `batch-dryrun-${crypto.randomUUID()}`,
        modelId,
        itemCount: items.length,
        status: 'disabled_dry_run',
        jsonlPayload,
      };
    }

    const res = await this.fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:batchGenerateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify({
          batch: {
            display_name: `value-prism-triage-${new Date().toISOString().slice(0, 10)}`,
            input_config: {
              jsonl: jsonlPayload,
              requests: {
                requests: items.map((item) => ({
                  metadata: { key: item.id },
                  request: {
                    contents: [{ parts: [{ text: `${item.headline}\n${item.shortSnippet}` }] }],
                  },
                })),
              },
            },
          },
        }),
      },
    );

    if (!res.ok) {
      throw new Error(`Gemini Batch API submission failed: HTTP ${res.status}`);
    }
    const payload = (await res.json()) as Record<string, unknown>;
    const inlineRows = extractInlineRows(payload);
    const outputJsonl =
      typeof payload.outputJsonl === 'string'
        ? payload.outputJsonl
        : typeof payload.output === 'string'
          ? payload.output
          : undefined;
    const rows = inlineRows ?? (outputJsonl ? this.parseBatchResultsJsonl(outputJsonl) : undefined);
    const done = payload.done === true || Boolean(rows && rows.length > 0);
    return {
      jobId: typeof payload.name === 'string' ? payload.name : `batch-${crypto.randomUUID()}`,
      modelId,
      itemCount: items.length,
      status: done ? 'completed' : 'submitted',
      jsonlPayload,
      ...(rows ? { rows } : {}),
    };
  }

  /**
   * Runs the triage batch end-to-end within a bounded deadline and returns parsed
   * outputs keyed by input id. Any transport error, deadline miss, or missing item
   * leaves that item absent so the pipeline can fall back to per-article triage.
   */
  async runTriageBatch(
    items: TriageInputItem[],
    options: TriageBatchRunOptions = {},
  ): Promise<TriageBatchRunResult> {
    const modelId = validateModel('gemini-3.5-flash-lite');
    const outputs = new Map<string, TriageOutput>();
    const errors: string[] = [];
    if (items.length === 0) {
      return { status: 'completed', modelId, itemCount: 0, outputs, errors };
    }
    if (!this.geminiEnabled || !this.apiKey) {
      return { status: 'disabled_dry_run', modelId, itemCount: items.length, outputs, errors };
    }

    const deadlineMs = options.deadlineMs ?? DEFAULT_BATCH_DEADLINE_MS;
    const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_BATCH_POLL_INTERVAL_MS;
    const sleep =
      options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const startedAt = Date.now();

    const collectRows = async (rows: BatchParsedRow[] | undefined) => {
      if (!rows || rows.length === 0) return;
      for (const row of rows) {
        if (row.output) {
          if (!outputs.has(row.key)) {
            outputs.set(row.key, row.output);
            await recordModelUsage(options.cache, modelId);
          }
        } else if (row.error) {
          errors.push(`${row.key}: ${row.error}`);
        }
      }
    };

    try {
      let submission: BatchJobSubmission;
      try {
        submission = await this.submitTriageBatch(items);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : 'Batch submission failed');
        return { status: 'fallback', modelId, itemCount: items.length, outputs, errors };
      }

      if (submission.status === 'disabled_dry_run') {
        return { status: 'disabled_dry_run', modelId, itemCount: items.length, outputs, errors };
      }
      await collectRows(submission.rows);
      if (outputs.size > 0) {
        return { status: 'completed', modelId, itemCount: items.length, outputs, errors };
      }

      // Submitted asynchronously: poll the operation until done or deadline.
      while (Date.now() - startedAt < deadlineMs) {
        await sleep(pollIntervalMs);
        if (Date.now() - startedAt >= deadlineMs) break;
        const res = await this.fetchImpl(
          `https://generativelanguage.googleapis.com/v1beta/${submission.jobId}`,
          {
            method: 'GET',
            headers: { 'x-goog-api-key': this.apiKey },
          },
        );
        if (!res.ok) {
          errors.push(`Batch poll failed: HTTP ${res.status}`);
          continue;
        }
        const payload = (await res.json()) as Record<string, unknown>;
        await collectRows(extractInlineRows(payload) ?? undefined);
        const outputJsonl =
          typeof payload.outputJsonl === 'string'
            ? payload.outputJsonl
            : typeof payload.output === 'string'
              ? payload.output
              : undefined;
        if (outputJsonl) {
          await collectRows(this.parseBatchResultsJsonl(outputJsonl));
        }
        if (outputs.size > 0 || payload.done === true) break;
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Batch execution failed');
    }

    if (outputs.size === 0) {
      return { status: 'fallback', modelId, itemCount: items.length, outputs, errors };
    }
    return { status: 'completed', modelId, itemCount: items.length, outputs, errors };
  }

  parseBatchResultsJsonl(jsonlOutput: string): BatchParsedRow[] {
    const lines = jsonlOutput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    return lines.map((line) => {
      try {
        const parsed = JSON.parse(line) as { key: string; response?: { text?: string }; error?: string };
        if (parsed.error) {
          return { key: parsed.key, error: parsed.error };
        }
        const validated = TriageOutputSchema.parse(JSON.parse(parsed.response?.text ?? '{}'));
        return { key: parsed.key, output: validated };
      } catch (err) {
        return { key: 'unknown', error: err instanceof Error ? err.message : 'Batch parse error' };
      }
    });
  }
}
