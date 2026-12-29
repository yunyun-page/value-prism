import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { assertBuildPresent } from '../helpers/assertBuildPresent';

const ICON_NAME_RE = /name:[`"']([a-z0-9-]+)[`"'],size:24/g;

function extractBundledIconNames(bundleSource: string): string[] {
  return [...bundleSource.matchAll(ICON_NAME_RE)].map((match) => match[1]);
}

describe('Client Bundle & Icon Chunking Regression Audit', () => {
  const root = process.cwd();

  it('does not group lucide-react into icons-vendor while preserving charts-vendor and react-vendor', () => {
    const viteConfig = fs.readFileSync(path.resolve(root, 'vite.config.ts'), 'utf8');

    expect(viteConfig).not.toContain('icons-vendor');
    expect(viteConfig).not.toContain('node_modules/lucide-react');
    expect(viteConfig).toMatch(/id\.includes\(['"]node_modules\/lightweight-charts['"]\)\s*\)\s*return\s+['"]charts-vendor['"]/);
    expect(viteConfig).toMatch(/return\s+['"]react-vendor['"]/);
  });

  it('lazy-loads NotFoundPage in App.tsx instead of statically importing it', () => {
    const appSource = fs.readFileSync(path.resolve(root, 'src/client/App.tsx'), 'utf8');

    expect(appSource).not.toMatch(/^\s*import\s+\{[^}]*NotFoundPage[^}]*\}\s+from\s+['"]\.\/pages\/NotFoundPage['"]/m);
    expect(appSource).toMatch(
      /const\s+NotFoundPage\s*=\s*lazy\(\(\)\s*=>\s*[\r\n\s]*import\(['"]\.\/pages\/NotFoundPage['"]\)/,
    );
  });

  it('emits no icons-vendor preload, keeps react-vendor decoupled, and excludes lazy-only icons from initial entry', () => {
    const distClientDir = path.resolve(root, '.cloudflare/output/v1/workers/default/assets');
    const indexHtmlPath = path.join(distClientDir, 'index.html');
    if (!assertBuildPresent(indexHtmlPath)) {
      return;
    }

    const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
    const assetsDir = path.join(distClientDir, 'assets');
    const assetFiles = fs.readdirSync(assetsDir);

    // 1. No icons-vendor chunk in dist/client/assets/ or dist/client/index.html.
    expect(assetFiles.filter((file) => file.startsWith('icons-vendor-'))).toEqual([]);
    expect(indexHtml).not.toContain('icons-vendor');

    // 2. index.html references only the core initial assets (entry JS, rolldown-runtime, react-vendor,
    // entry CSS, and optionally the tiny shared createLucideIcon helper when PulsePage is statically imported).
    const initialAssetRefs = [...indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    const allowedInitialPatterns = [
      /^\/assets\/index-[^/]+\.js$/,
      /^\/assets\/rolldown-runtime-[^/]+\.js$/,
      /^\/assets\/react-vendor-[^/]+\.js$/,
      /^\/assets\/createLucideIcon-[^/]+\.js$/,
      /^\/assets\/index-[^/]+\.css$/,
    ];
    expect(initialAssetRefs.length).toBeGreaterThanOrEqual(4);
    expect(initialAssetRefs.length).toBeLessThanOrEqual(5);
    for (const ref of initialAssetRefs) {
      expect(
        allowedInitialPatterns.some((re) => re.test(ref)),
        `Unexpected initial preloaded asset in index.html: ${ref}`,
      ).toBe(true);
    }
    expect(initialAssetRefs.some((ref) => /^\/assets\/index-[^/]+\.js$/.test(ref))).toBe(true);
    expect(initialAssetRefs.some((ref) => /^\/assets\/rolldown-runtime-[^/]+\.js$/.test(ref))).toBe(true);
    expect(initialAssetRefs.some((ref) => /^\/assets\/react-vendor-[^/]+\.js$/.test(ref))).toBe(true);
    expect(initialAssetRefs.some((ref) => /^\/assets\/index-[^/]+\.css$/.test(ref))).toBe(true);

    // 3. react-vendor imports only rolldown-runtime and has no cross-chunk dependency on icons.
    const reactVendorFile = assetFiles.find((file) => file.startsWith('react-vendor-') && file.endsWith('.js'));
    expect(reactVendorFile, 'react-vendor chunk must exist').toBeDefined();
    const reactVendorSource = fs.readFileSync(path.join(assetsDir, reactVendorFile!), 'utf8');
    const reactVendorImports = [...reactVendorSource.matchAll(/from\s*["'](\.\/[^"']+)["']/g)].map((m) => m[1]);
    expect(reactVendorImports).toHaveLength(1);
    expect(reactVendorImports[0]).toMatch(/^\.\/rolldown-runtime-[^/]+\.js$/);

    // 4. NotFoundPage is emitted as its own lazy chunk.
    const notFoundChunk = assetFiles.find((file) => file.startsWith('NotFoundPage-') && file.endsWith('.js'));
    expect(notFoundChunk, 'NotFoundPage lazy chunk must exist').toBeDefined();
    const notFoundIcons = extractBundledIconNames(fs.readFileSync(path.join(assetsDir, notFoundChunk!), 'utf8'));
    expect(notFoundIcons).toContain('compass');

    // 5. Lazy-only icons (NotFoundPage + SyncStatusPage) must not enter the initial entry or preloaded JS chunks.
    const lazyOnlyIcons = ['compass', 'circle-pause', 'circle-question-mark', 'power-off'];
    const preloadedJsFiles = initialAssetRefs
      .filter((ref) => ref.endsWith('.js'))
      .map((ref) => ref.replace('/assets/', ''));
    expect(preloadedJsFiles.length).toBeGreaterThan(0);

    for (const jsFile of preloadedJsFiles) {
      const icons = extractBundledIconNames(fs.readFileSync(path.join(assetsDir, jsFile), 'utf8'));
      for (const forbiddenIcon of lazyOnlyIcons) {
        expect(icons, `Lazy-only icon "${forbiddenIcon}" leaked into initial chunk ${jsFile}`).not.toContain(
          forbiddenIcon,
        );
      }
    }
  });
});
