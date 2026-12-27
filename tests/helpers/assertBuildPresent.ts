import fs from 'node:fs';

export function assertBuildPresent(targetPath: string): boolean {
  if (fs.existsSync(targetPath)) return true;
  if (process.env.REQUIRE_BUNDLE_AUDIT === '1') {
    throw new Error(
      `Built artifact missing at ${targetPath}; run \`npm run build\` before running bundle audits.`,
    );
  }
  return false;
}
