#!/usr/bin/env node
/**
 * Post-build hygiene for `npm run build`.
 *
 * The Cloudflare Vite plugin copies the local `.dev.vars` (real API keys) into
 * the Worker output directory (`dist/<worker>/.dev.vars`) so workerd can read
 * it during local development. That copy must never survive a production
 * build: the whole `dist/` tree is the deployable artifact, and a stray
 * `.dev.vars`/`.env` there would ship secrets alongside the bundle.
 *
 * This script removes every `.dev.vars` / `.env*` file under `dist/` after
 * `vite build` runs. Local `npm run dev` is unaffected (it reads the root
 * `.dev.vars`, not the build output).
 */
import fs from 'node:fs';
import path from 'node:path';

const scanRoots = [
  path.resolve(process.cwd(), '.cloudflare', 'output'),
  path.resolve(process.cwd(), 'dist'),
];
const SECRET_FILE = /^\.dev\.vars$|^\.env(\..*)?$/;

function stripSecrets(dir) {
  if (!fs.existsSync(dir)) return [];
  const removed = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removed.push(...stripSecrets(full));
    } else if (SECRET_FILE.test(entry.name)) {
      fs.rmSync(full);
      removed.push(path.relative(process.cwd(), full));
    }
  }
  return removed;
}

const removed = scanRoots.flatMap((dir) => stripSecrets(dir));
if (removed.length > 0) {
  console.log(`[strip-build-secrets] Removed secret file(s) from build output: ${removed.join(', ')}`);
} else {
  console.log('[strip-build-secrets] No secret files found under build output.');
}
