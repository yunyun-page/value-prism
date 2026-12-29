import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { assertBuildPresent } from '../tests/helpers/assertBuildPresent.ts';

process.env.REQUIRE_BUNDLE_AUDIT = '1';
const missingTarget = path.resolve(process.cwd(), 'dist', '__eval_missing_bundle__', 'index.js');
let threw = false;
try {
  assertBuildPresent(missingTarget);
} catch {
  threw = true;
}
if (!threw) {
  console.error('assertBuildPresent did not throw with REQUIRE_BUNDLE_AUDIT=1 when target is missing');
  process.exit(1);
}

if (!fs.existsSync(path.resolve(process.cwd(), '.cloudflare', 'output', 'v1', 'workers', 'default', 'bundle', 'index.js'))) {
  const build = spawnSync('npm run build', { shell: true, stdio: 'inherit' });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const audit = spawnSync(
  'npx vitest run tests/unit/worker-bundle-audit.test.ts tests/unit/client-bundle-audit.test.ts --reporter=dot',
  { shell: true, stdio: 'inherit', env: { ...process.env, REQUIRE_BUNDLE_AUDIT: '1' } },
);
process.exit(audit.status ?? 1);
