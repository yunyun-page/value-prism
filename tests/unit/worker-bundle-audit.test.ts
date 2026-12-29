import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { SEED_SECURITY_COUNT } from '@/worker/db/fxFallback';
import { assertBuildPresent } from '../helpers/assertBuildPresent';
import { SEED_SECURITIES } from '@/worker/db/seedData';

const STATIC_IMPORT_RE = /^\s*import\s+(?!type\b)[\s\S]*?\bfrom\s+['"]([^'"]+)['"]/gm;

function extractStaticValueImports(source: string): string[] {
  const specs: string[] = [];
  for (const match of source.matchAll(STATIC_IMPORT_RE)) {
    specs.push(match[1]);
  }
  return specs;
}

describe('Cloudflare Worker Bundle & Import Hygiene Audit', () => {
  const root = process.cwd();
  const routesDir = path.resolve(root, 'src/worker/routes');

  it('keeps SEED_SECURITY_COUNT in exact parity with SEED_SECURITIES.length', () => {
    expect(SEED_SECURITY_COUNT).toBe(SEED_SECURITIES.length);
  });

  it('forbids Worker route handlers from statically importing pipeline, Gemini SDK, market-data barrel, or seedData', () => {
    const routeFiles = fs.readdirSync(routesDir).filter((f) => f.endsWith('.ts'));
    expect(routeFiles.length).toBeGreaterThan(0);

    for (const file of routeFiles) {
      const content = fs.readFileSync(path.join(routesDir, file), 'utf8');
      const imports = extractStaticValueImports(content);

      for (const spec of imports) {
        expect(spec, `${file} must not statically import sync/pipeline.ts`).not.toMatch(/services\/sync\/pipeline$/);
        expect(spec, `${file} must not statically import @google/genai`).not.toBe('@google/genai');
        expect(spec, `${file} must not statically import gemini/client.ts`).not.toMatch(/services\/gemini\/client$/);
        expect(spec, `${file} must not statically import market-data barrel`).not.toMatch(/services\/market-data(\/index)?$/);
        expect(spec, `${file} must not statically import seedData.ts`).not.toMatch(/db\/seedData$/);
      }
    }
  });

  it('forbids static top-level imports of seedData.ts in repository.ts, bootstrap.ts, and frankfurter.ts', () => {
    const targetFiles = [
      'src/worker/db/repository.ts',
      'src/worker/db/bootstrap.ts',
      'src/worker/services/fx/frankfurter.ts',
    ];

    for (const rel of targetFiles) {
      const content = fs.readFileSync(path.resolve(root, rel), 'utf8');
      const imports = extractStaticValueImports(content);
      for (const spec of imports) {
        expect(spec, `${rel} must not statically import seedData`).not.toMatch(/seedData$/);
      }
    }
  });

  it('keeps the built Worker eager startup bundle minified, under 180 kB, and free of dead SDK/seed code', () => {
    const workerDistDir = path.resolve(root, '.cloudflare/output/v1/workers/default/bundle');
    const entryPath = path.join(workerDistDir, 'index.js');
    if (!assertBuildPresent(entryPath)) {
      return;
    }

    const entryContent = fs.readFileSync(entryPath, 'utf8');
    let eagerBytes = Buffer.byteLength(entryContent, 'utf8');
    const eagerParts = [entryContent];

    const assetsDir = path.join(workerDistDir, 'assets');
    let seedChunkCount = 0;
    if (fs.existsSync(assetsDir)) {
      for (const file of fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'))) {
        const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
        if (file.startsWith('seedData-')) {
          seedChunkCount += 1;
        } else {
          eagerBytes += Buffer.byteLength(content, 'utf8');
          eagerParts.push(content);
        }
      }
    }

    const eagerBundle = eagerParts.join('\n');

    // Eager startup bundle must be well under 180 kB (down from 546.85 kB baseline).
    expect(eagerBytes).toBeLessThan(180 * 1024);

    // Dead offline sync / Gemini SDK / Zod JSON Schema compiler code must be absent.
    expect(eagerBundle).not.toContain('toJSONSchema');
    expect(eagerBundle).not.toContain('TriageOutputSchema');
    expect(eagerBundle).not.toContain('ValueTrapOutputSchema');
    expect(eagerBundle).not.toContain('GoogleGenAI');
    expect(eagerBundle).not.toContain('HARM_CATEGORY_HATE_SPEECH');

    // Seed fixtures must be split into a lazy chunk rather than eagerly evaluated at startup.
    expect(seedChunkCount).toBeGreaterThanOrEqual(1);
    expect(eagerBundle).not.toContain('iShares Edge MSCI World Value Factor UCITS ETF');
    expect(eagerBundle).toMatch(/import\(["'`]\.\/(?:assets\/)?seedData-[^"'`]+\.js["'`]\)/);
  });
});
