import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATASET_PATH = path.join(ROOT, 'evals', 'failures.jsonl');

function parseArgs(argv) {
  const opts = { tracePath: null, cases: null, json: false, outPath: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--trace') opts.tracePath = path.resolve(argv[++i]);
    else if (arg === '--case') opts.cases = new Set(argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
    else if (arg === '--json') opts.json = true;
    else if (arg === '--out') opts.outPath = path.resolve(argv[++i]);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

export function parseJsonc(source) {
  let out = '';
  let inString = false;
  let quote = '';
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += next ?? '';
        i += 1;
      } else if (ch === quote) {
        inString = false;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return JSON.parse(out);
}

function getByPath(obj, dottedKey) {
  return dottedKey.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

function runCommandGrader(grader, timeoutMs) {
  const env = { ...process.env, ...(grader.env ?? {}) };
  const res = spawnSync(grader.command, {
    cwd: ROOT,
    shell: true,
    env,
    encoding: 'utf-8',
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
  });
  const output = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
  return {
    passed: res.status === 0 && !res.error,
    detail: res.status === 0 && !res.error ? '' : output.slice(-1800),
  };
}

function runConfigGrader(grader) {
  const fullPath = path.join(ROOT, grader.file);
  const raw = fs.readFileSync(fullPath, 'utf8');
  const doc = grader.file.endsWith('.jsonc') ? parseJsonc(raw) : JSON.parse(raw);
  const mismatches = [];
  for (const [key, expected] of Object.entries(grader.expect ?? {})) {
    try {
      assert.deepStrictEqual(getByPath(doc, key), expected);
    } catch {
      mismatches.push(`${key}=${JSON.stringify(getByPath(doc, key))} (expected ${JSON.stringify(expected)})`);
    }
  }
  return { passed: mismatches.length === 0, detail: mismatches.join('; ') };
}

function loadTraceEvents(tracePath) {
  const raw = fs.readFileSync(tracePath, 'utf8').trim();
  if (!raw) return [];
  if (raw.startsWith('[')) return JSON.parse(raw);
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function evaluateTrace(grader, events) {
  const serialized = events.map((e) => (typeof e === 'string' ? e : JSON.stringify(e)));
  const haystack = serialized.join('\n');
  const errors = [];
  for (const pattern of grader.forbidden ?? []) {
    const re = new RegExp(pattern, 'i');
    if (re.test(haystack)) errors.push(`forbidden match: ${pattern}`);
  }
  for (const pattern of grader.required ?? []) {
    const re = new RegExp(pattern, 'i');
    if (!re.test(haystack)) errors.push(`missing required: ${pattern}`);
  }
  return errors;
}

function runTraceGrader(grader, traceEvents) {
  if (traceEvents !== null) {
    const errors = evaluateTrace(grader, traceEvents);
    return { passed: errors.length === 0, detail: errors.join('; ') };
  }
  const fixtureErrors = evaluateTrace(grader, grader.fixture ?? []);
  if (fixtureErrors.length > 0) {
    return { passed: false, detail: `fixture failed grader: ${fixtureErrors.join('; ')}` };
  }
  const negative = grader.negativeFixture ?? [];
  const negativeErrors = evaluateTrace(grader, negative);
  if (negativeErrors.length === 0) {
    return { passed: false, detail: 'negativeFixture was not rejected by trace grader' };
  }
  return { passed: true, detail: '' };
}

export function runDataset({ tracePath = null, caseFilter = null } = {}) {
  const lines = fs.readFileSync(DATASET_PATH, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
  const cases = lines.map((l, idx) => {
    try {
      return JSON.parse(l);
    } catch (err) {
      throw new Error(`Invalid JSONL at evals/failures.jsonl:${idx + 1}: ${err.message}`);
    }
  });
  const traceEvents = tracePath ? loadTraceEvents(tracePath) : null;
  const selected = caseFilter ? cases.filter((c) => caseFilter.has(c.id)) : cases;

  const results = [];
  for (const item of selected) {
    const started = Date.now();
    const timeoutMs = item.grader.timeoutMs ?? 180_000;
    let outcome;
    try {
      if (item.grader.type === 'command') outcome = runCommandGrader(item.grader, timeoutMs);
      else if (item.grader.type === 'config') outcome = runConfigGrader(item.grader);
      else if (item.grader.type === 'trace') outcome = runTraceGrader(item.grader, traceEvents);
      else outcome = { passed: false, detail: `Unsupported grader type: ${item.grader.type}` };
    } catch (err) {
      outcome = { passed: false, detail: String(err?.message ?? err) };
    }
    results.push({
      id: item.id,
      title: item.title,
      graderType: item.grader.type,
      passed: outcome.passed,
      durationMs: Date.now() - started,
      ...(outcome.detail ? { detail: outcome.detail } : {}),
    });
  }
  return results;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  const results = runDataset({ tracePath: opts.tracePath, caseFilter: opts.cases });
  const passedCount = results.filter((r) => r.passed).length;
  const report = { total: results.length, passed: passedCount, results };

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    for (const r of results) {
      process.stdout.write(`${r.passed ? 'PASS' : 'FAIL'} ${r.id} (${r.graderType}, ${r.durationMs}ms) — ${r.title}\n`);
      if (!r.passed && r.detail) process.stdout.write(`  ${r.detail.replace(/\n/g, '\n  ')}\n`);
    }
    process.stdout.write(`${passedCount}/${results.length} passed\n`);
  }
  if (opts.outPath) {
    fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
    fs.writeFileSync(opts.outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }
  process.exit(passedCount === results.length && results.length > 0 ? 0 : 1);
}
