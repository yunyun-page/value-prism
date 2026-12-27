import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { ALLOWED_COUNTRY_CODES, validateDevelopedEquity } from '@/shared/allowlist';
import {
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  INLINE_THEME_SCRIPT_SHA256,
  YUNYUN_HUB_ORIGIN,
} from '@/shared/securityHeaders';
import { SEED_HOLDINGS, SEED_LISTINGS, SEED_SECURITIES } from '@/worker/db/seedData';
import { assertBuildPresent } from '../helpers/assertBuildPresent';

function collectFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

describe('Value Prism Static Compliance & Architecture Audit', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const srcFiles = collectFiles(srcRoot, ['.ts', '.tsx']);

  it('contains zero deprecated/disallowed Gemini model IDs across src/', () => {
    const forbidden = [/gemini-2\.5-/i, /gemini-2\.0-/i, /gemini-1\.5-/i, /gemini-4-carbon/i];
    for (const file of srcFiles) {
      if (file.endsWith('model-policy.ts')) continue;
      const content = fs.readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(content, `Forbidden Gemini model pattern ${pattern} in ${file}`).not.toMatch(pattern);
      }
    }
  });

  it('contains zero deprecated TradingView v4 chart calls and enforces v5 + attributionLogo: true', () => {
    const chartFile = path.resolve(srcRoot, 'client/components/charts/ValuePrismChart.tsx');
    const chartContent = fs.readFileSync(chartFile, 'utf8');

    expect(chartContent).toContain('CandlestickSeries');
    expect(chartContent).toContain('HistogramSeries');
    expect(chartContent).toContain('createSeriesMarkers');
    expect(chartContent).toContain('attributionLogo: true');

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `Deprecated v4 addCandlestickSeries in ${file}`).not.toContain('addCandlestickSeries');
      expect(content, `Deprecated v4 addHistogramSeries in ${file}`).not.toContain('addHistogramSeries');
      expect(content, `Deprecated v4 setMarkers in ${file}`).not.toContain('.setMarkers(');
    }
  });

  it('ensures 100% of seeded securities pass allowlist, cover all 23 developed markets, and AVDV holds small-cap value', () => {
    expect(SEED_SECURITIES.length).toBeGreaterThanOrEqual(45);
    const coveredCountries = new Set<string>();
    for (const sec of SEED_SECURITIES) {
      coveredCountries.add(sec.countryCode);
      const listings = SEED_LISTINGS.filter((l) => l.securityId === sec.id);
      expect(listings.length).toBeGreaterThan(0);
      for (const l of listings) {
        const res = validateDevelopedEquity({ countryCode: sec.countryCode, mic: l.mic, assetClass: 'EQUITY' });
        expect(res.allowed, `${sec.name} (${sec.countryCode}/${l.mic}) failed allowlist`).toBe(true);
      }
    }
    expect(coveredCountries.size).toBe(ALLOWED_COUNTRY_CODES.length);

    const avdvSecIds = SEED_HOLDINGS.filter((h) => h.etfTicker === 'AVDV').map((h) => h.securityId);
    expect(avdvSecIds.length).toBeGreaterThanOrEqual(10);
    for (const sid of avdvSecIds) {
      const sec = SEED_SECURITIES.find((s) => s.id === sid)!;
      expect(sec.marketCapUsdBillions, `AVDV holding ${sec.name} should be small/mid cap`).toBeLessThanOrEqual(15);
    }
  });

  it('keeps daily_briefings single-live-row integrity across migrations and the runtime bootstrap DDL', () => {
    // 0001 created daily_briefings with no PK/UNIQUE while bootstrap.ts declared `id PRIMARY KEY`:
    // INSERT OR REPLACE then duplicated rows in migration-created (production) databases.
    const migration5 = fs.readFileSync(
      path.resolve(process.cwd(), 'migrations/0005_daily_briefings_unique_scope.sql'),
      'utf8',
    );
    expect(migration5).toContain('GROUP BY scope');
    expect(migration5).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_briefings_scope ON daily_briefings\(scope\)/);

    const bootstrap = fs.readFileSync(path.resolve(srcRoot, 'worker/db/bootstrap.ts'), 'utf8');
    expect(bootstrap).toContain('scope TEXT NOT NULL UNIQUE');
  });

  it('keeps bootstrap DDL in parity with every migration CREATE TABLE/INDEX', () => {
    // bootstrap.ts re-declares the schema for databases created without running
    // migrations; any drift (historically: daily_briefings, forensic_audits,
    // several indexes) silently changes production behavior depending on which
    // path created the DB. Require every named migration object to appear in
    // the bootstrap source.
    const migrationsDir = path.resolve(process.cwd(), 'migrations');
    const bootstrap = fs.readFileSync(path.resolve(srcRoot, 'worker/db/bootstrap.ts'), 'utf8');
    const objectNames = new Set<string>();
    for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'))) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      for (const match of sql.matchAll(/CREATE (?:UNIQUE )?(?:TABLE|INDEX|VIRTUAL TABLE) (?:IF NOT EXISTS )?(\w+)/gi)) {
        objectNames.add(match[1]);
      }
    }
    expect(objectNames.size).toBeGreaterThan(15);
    for (const name of objectNames) {
      expect(bootstrap, `bootstrap.ts is missing migration object ${name}`).toContain(name);
    }
  });

  it('ensures EU DSM Art. 15 DDL has no full article body column in news_source_articles', () => {
    const ddl = fs.readFileSync(path.resolve(process.cwd(), 'migrations/0001_init.sql'), 'utf8');
    const match = ddl.match(/CREATE TABLE IF NOT EXISTS news_source_articles\s*\(([\s\S]*?)\);/i);
    expect(match).toBeTruthy();
    const tableDef = match![1].toLowerCase();
    expect(tableDef).not.toMatch(/\bbody\b/);
    expect(tableDef).not.toMatch(/\bfull_text\b/);
    expect(tableDef).toContain('short_snippet');
    expect(tableDef).toContain('canonical_url');
  });

  it('contains zero hardcoded API keys or secrets in src/', () => {
    const secretPatterns = [/AIza[0-9A-Za-z_-]{30,}/, /sk-[0-9A-Za-z]{20,}/];
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      for (const p of secretPatterns) {
        expect(content, `Potential hardcoded secret in ${file}`).not.toMatch(p);
      }
    }
  });

  it('keeps public/_headers in strict parity with the shared security-header policy', () => {
    const headersFile = path.resolve(process.cwd(), 'public/_headers');
    const content = fs.readFileSync(headersFile, 'utf8');

    // Every base header + the production CSP from the single source module must appear verbatim.
    const expected = buildSecurityHeaders({ production: true });
    for (const [name, value] of Object.entries(expected)) {
      expect(content, `${name} missing from public/_headers`).toContain(`${name}: ${value}`);
    }

    // The asset-served document must use the strict production CSP (no dev eval/inline scripts).
    const prodCsp = buildContentSecurityPolicy({ production: true });
    expect(prodCsp).not.toContain("'unsafe-inline' 'unsafe-eval'");
    expect(content).toContain('Content-Security-Policy: ' + prodCsp);

    // Content-hashed bundles stay immutable at the edge and in the browser.
    expect(content).toMatch(/\/assets\/\*[\s\S]*?Cache-Control: public, max-age=31536000, immutable/);

    // Production responses pin HTTPS via HSTS, and the SPA document revalidates on each deploy.
    expect(content).toContain('Strict-Transport-Security: max-age=15552000; includeSubDomains');
    expect(buildSecurityHeaders({ production: true })['Strict-Transport-Security']).toBe(
      'max-age=15552000; includeSubDomains',
    );
    expect(buildSecurityHeaders({ production: false })['Strict-Transport-Security']).toBeUndefined();
    expect(content).toMatch(/\/index\.html[\s\S]*?Cache-Control: public, max-age=0, must-revalidate/);
  });

  it('has no yunyun.page floating widget and shows the hub mark only as a lockup brand image', () => {
    expect(YUNYUN_HUB_ORIGIN).toBe('https://yunyun.page');

    // The floating hub widget script must be gone entirely.
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).not.toContain('https://yunyun.page/nav.js');
    expect(html).not.toContain('data-position="bottom-right"');

    // Per-route headers: the Yunyun hub mark appears only as brand chrome in
    // the common brand lockup that leads every route header (hub + divider +
    // service logo/name). Theme-switched (dark: logo-mark.svg, light:
    // favicon.svg), muted at opacity-[0.78] until hover, drag disabled.
    const shellChrome = fs.readFileSync(
      path.resolve(srcRoot, 'client/components/layout/ShellChrome.tsx'),
      'utf8',
    );
    expect(shellChrome.indexOf('href="https://yunyun.page"')).toBeGreaterThanOrEqual(0);
    expect(shellChrome).toContain("t('shell.hubLink')");
    expect(shellChrome).not.toContain('aria-label="윤윤 서비스 허브로 이동"');
    expect(shellChrome).toContain("theme === 'dark'");
    expect(shellChrome).toContain("'https://yunyun.page/logo-mark.svg'");
    expect(shellChrome).toContain("'https://yunyun.page/favicon.svg'");
    // HubMark is the single <img> definition behind every hub placement; its
    // width/height attrs come from attrSize (24px default, 32px in the lockup
    // so hub and service marks share the same 1:1 size spec).
    expect(shellChrome).toContain('width={attrSize}');
    expect(shellChrome).toContain('attrSize = 24');
    expect(shellChrome).toContain('attrSize={32}');
    expect(shellChrome).toContain('block w-7 h-7 sm:w-8 sm:h-8');
    expect(shellChrome).toContain('opacity-[0.78]');
    expect(shellChrome).toContain('hover:opacity-100');
    // The common lockup leads the one global header used on every route.
    expect(shellChrome.match(/BrandLockup/g)?.length).toBeGreaterThanOrEqual(2);
    expect(shellChrome).toContain('export function GlobalHeader');
    // Lockup chrome is non-selectable; hub links + img disable dragging.
    expect(shellChrome).toContain('select-none');
    expect(shellChrome).toContain('[-webkit-user-drag:none]');
    expect(shellChrome.match(/draggable=\{false\}/g)?.length).toBeGreaterThanOrEqual(3);

    // Only the hub logo <img> is allowed by the production CSP — no hub script, no
    // projects.json fetch, and no sibling-subdomain (*.yunyun.page) images.
    const prodCsp = buildContentSecurityPolicy({ production: true });
    expect(prodCsp).toContain(
      `script-src 'self' '${INLINE_THEME_SCRIPT_SHA256}' https://static.cloudflareinsights.com;`,
    );
    expect(prodCsp.split(';').find((d) => d.trim().startsWith('script-src'))).not.toContain('yunyun.page');
    expect(prodCsp).toContain(
      "connect-src 'self' https://static.cloudflareinsights.com https://cloudflareinsights.com;",
    );
    expect(prodCsp).toContain("img-src 'self' data: https://yunyun.page;");
    expect(prodCsp).not.toContain('*.yunyun.page');
    expect(prodCsp).not.toContain('nav.js');
    // 'unsafe-inline' style elements remain for the TradingView attribution logo, which
    // injects a runtime <style> element (layout.attributionLogo is licence-required).
    expect(prodCsp).toContain("style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com;");
  });

  it('ships SEO metadata, a favicon, and robots.txt in the static shell', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('name="description"');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('rel="canonical"');
    expect(html).toContain('href="/favicon.svg"');
    expect(fs.existsSync(path.resolve(process.cwd(), 'public/favicon.svg'))).toBe(true);
    const robots = fs.readFileSync(path.resolve(process.cwd(), 'public/robots.txt'), 'utf8');
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Sitemap: https://valueprism.yunyun.page/sitemap.xml');

    // No-JS fallback content is present for crawlers/clients without JavaScript.
    expect(html).toContain('<noscript>');
    expect(html).toContain('href="/sitemap.xml"');

    // Sitemap lists every static shell route plus the 7 stable anchor ETF detail pages.
    const sitemap = fs.readFileSync(path.resolve(process.cwd(), 'public/sitemap.xml'), 'utf8');
    for (const route of ['/', '/screener', '/compare', '/etfs', '/wire', '/sync']) {
      expect(sitemap, `sitemap missing ${route}`).toContain(`<loc>https://valueprism.yunyun.page${route}</loc>`);
    }
    for (const ticker of ['IWVL', 'XDEV', 'EFV', 'VLUE', 'VTV', 'DFIV', 'AVDV']) {
      expect(sitemap, `sitemap missing /etfs/${ticker}`).toContain(
        `<loc>https://valueprism.yunyun.page/etfs/${ticker}</loc>`,
      );
    }
  });

  it('keeps the CSP inline-script hash in sync with the theme bootstrap in index.html', async () => {
    const extractInlineScript = (html: string): string | null => html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? null;
    const sha256Base64 = (text: string): string =>
      'sha256-' + crypto.createHash('sha256').update(text, 'utf8').digest('base64');

    const sourceHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const sourceScript = extractInlineScript(sourceHtml);
    expect(sourceScript, 'index.html must keep its inline theme-bootstrap script').toBeTruthy();
    const sourceHash = sha256Base64(sourceScript!);
    expect(
      sourceHash,
      `index.html inline script hash drifted from INLINE_THEME_SCRIPT_SHA256 — regenerate it (expected: ${sourceHash})`,
    ).toBe(INLINE_THEME_SCRIPT_SHA256);

    // If a production build is present, the served document must hash identically.
    const distHtmlPath = path.resolve(process.cwd(), 'dist/client/index.html');
    if (assertBuildPresent(distHtmlPath)) {
      const distScript = extractInlineScript(fs.readFileSync(distHtmlPath, 'utf8'));
      expect(distScript).toBeTruthy();
      expect(sha256Base64(distScript!)).toBe(INLINE_THEME_SCRIPT_SHA256);
    }
  });

  it('contains zero hardcoded English string literals in aria-label, StatusAnnouncer message, or StatusIcon label props across src/client/', () => {
    const clientTsxFiles = collectFiles(path.resolve(srcRoot, 'client'), ['.tsx']);
    // Explicit narrow allowlist for any non-translatable proper names if ever needed.
    const ALLOWLIST: ReadonlyArray<{ file: string; snippet: string; reason: string }> = [];

    const isAllowed = (relPath: string, snippet: string) =>
      ALLOWLIST.some((entry) => entry.file === relPath && snippet.includes(entry.snippet));

    const stripTemplateExpressions = (tpl: string): string => tpl.replace(/\$\{[^}]*\}/g, ' ');
    const hasEnglishWord = (text: string): boolean => /[A-Za-z]{2,}/.test(text);

    const violations: string[] = [];

    for (const file of clientTsxFiles) {
      const relPath = path.relative(process.cwd(), file).replace(/\\/g, '/');
      const content = fs.readFileSync(file, 'utf8');

      // 1. aria-label="..."
      for (const m of content.matchAll(/\baria-label="([^"]+)"/g)) {
        if (hasEnglishWord(m[1]) && !isAllowed(relPath, m[0])) {
          violations.push(`${relPath}: hardcoded ${m[0]}`);
        }
      }

      // 2. aria-label={`...`}
      for (const m of content.matchAll(/\baria-label=\{`([^`]+)`\}/g)) {
        const staticParts = stripTemplateExpressions(m[1]);
        if (hasEnglishWord(staticParts) && !isAllowed(relPath, m[0])) {
          violations.push(`${relPath}: hardcoded template ${m[0]}`);
        }
      }

      // 3. <StatusAnnouncer ... message="..." /> or message={`...`}
      for (const m of content.matchAll(/<StatusAnnouncer\b[^>]*\bmessage=(?:"([^"]+)"|\{`([^`]+)`\})/g)) {
        const raw = m[1] ?? stripTemplateExpressions(m[2] ?? '');
        if (hasEnglishWord(raw) && !isAllowed(relPath, m[0])) {
          violations.push(`${relPath}: hardcoded StatusAnnouncer ${m[0]}`);
        }
      }

      // 4. <StatusIcon ... label="..." /> or label={`...`}
      for (const m of content.matchAll(/<StatusIcon\b[^>]*\blabel=(?:"([^"]+)"|\{`([^`]+)`\})/g)) {
        const raw = m[1] ?? stripTemplateExpressions(m[2] ?? '');
        if (hasEnglishWord(raw) && !isAllowed(relPath, m[0])) {
          violations.push(`${relPath}: hardcoded StatusIcon ${m[0]}`);
        }
      }
    }

    expect(
      violations,
      `Found hardcoded English ARIA / live-region literals (localize via useI18n().t()):\n${violations.join('\n')}`,
    ).toEqual([]);
  });

  it('contains zero raw target="_blank" attributes outside ExternalSourceLink.tsx across src/client/', () => {
    const clientTsxFiles = collectFiles(path.resolve(srcRoot, 'client'), ['.tsx']);
    const allowedRelPath = 'src/client/components/ExternalSourceLink.tsx';
    const rawTargetBlankPattern = /\btarget\s*=\s*(?:["']_blank["']|\{\s*["']_blank["']\s*\})/g;

    const violations: string[] = [];
    for (const file of clientTsxFiles) {
      const relPath = path.relative(process.cwd(), file).replace(/\\/g, '/');
      if (relPath === allowedRelPath) continue;
      const content = fs.readFileSync(file, 'utf8');
      for (const m of content.matchAll(rawTargetBlankPattern)) {
        violations.push(`${relPath}: raw ${m[0]}`);
      }
    }

    expect(
      violations,
      `Found raw target="_blank" outside ${allowedRelPath} (use ExternalSourceLink instead):\n${violations.join('\n')}`,
    ).toEqual([]);
  });

  it('contains zero hardcoded English JSX text nodes, title attributes, sr-only spans, or aria-valuetext/valueText props across src/client/', () => {
    const clientTsxFiles = collectFiles(path.resolve(srcRoot, 'client'), ['.tsx']);

    // Narrow, documented allowlist for non-translatable brand names, keyboard shortcuts,
    // and WCAG 2.2 SC 3.1.2-exempt financial acronyms, ISO codes, and technical units.
    const ALLOWED_PHRASES = new Set<string>([
      'Value Prism', // Product brand name
      'Ctrl K', // Keyboard shortcut keycaps
      'EN', // Locale toggle indicator
      'KO', // Locale toggle indicator
      'P/E', // Standard financial acronym
      'P/B', // Standard financial acronym
      'ETF', // Standard financial acronym
      'ETFs', // Standard financial acronym
      'FCF', // Standard financial acronym
      'USD', // ISO 4217 currency code
      'USD/', // Currency unit prefix in quota/price displays
      'GBP', // ISO 4217 currency code
      'EUR', // ISO 4217 currency code
      'GICS', // Standard industry taxonomy acronym
      'TER', // Standard ETF expense ratio acronym
      'AUM', // Standard ETF assets-under-management acronym
      'ISIN', // ISO 6166 identifier acronym
      'MIC', // ISO 10383 market identifier code
      'UTC', // Universal Time Coordinated
      'ms', // Milliseconds unit
      'KV', // Cloudflare KV product acronym
      'D1', // Cloudflare D1 product acronym
      'SMA', // Technical indicator acronym (SMA 20 / SMA 50)
      'Vol', // Chart volume legend abbreviation
      'vs', // Latin abbreviation in benchmark comparison
      'FX', // Foreign exchange acronym
      'EV', // Enterprise Value acronym
      'CFO', // Cash Flow from Operations acronym
      'ROA', // Return on Assets acronym
      'EPS', // Earnings Per Share acronym
      'ROE', // Return on Equity acronym
      'BPS', // Basis points unit
      'bps', // Basis points unit
      'px', // CSS pixel unit
      '1M',
      '3M',
      '6M',
      '1Y',
      '3Y',
      '5Y',
      'YTD',
      'MAX',
      'OK',
    ]);

    const hasDisallowedEnglish = (raw: string): boolean => {
      const normalized = raw.replace(/\s+/g, ' ').trim();
      if (!normalized || ALLOWED_PHRASES.has(normalized)) return false;

      // Remove allowed multi-word phrases first, then check remaining alphabetic tokens.
      let remaining = normalized;
      for (const phrase of ALLOWED_PHRASES) {
        if (phrase.includes(' ') || phrase.includes('/')) {
          remaining = remaining.split(phrase).join(' ');
        }
      }

      const words = remaining.match(/[A-Za-z]{2,}/g);
      if (!words) return false;
      return words.some((word) => !ALLOWED_PHRASES.has(word));
    };

    const extractStaticStrings = (expr: ts.Expression): string[] => {
      if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
        return [expr.text];
      }
      if (ts.isTemplateExpression(expr)) {
        const parts: string[] = [];
        if (expr.head.text) parts.push(expr.head.text);
        for (const span of expr.templateSpans) {
          if (span.literal.text) parts.push(span.literal.text);
        }
        return parts;
      }
      if (ts.isParenthesizedExpression(expr)) {
        return extractStaticStrings(expr.expression);
      }
      if (ts.isConditionalExpression(expr)) {
        return [...extractStaticStrings(expr.whenTrue), ...extractStaticStrings(expr.whenFalse)];
      }
      if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        return [...extractStaticStrings(expr.left), ...extractStaticStrings(expr.right)];
      }
      return [];
    };

    const isSrOnlyElement = (opening: ts.JsxOpeningElement | ts.JsxSelfClosingElement): boolean => {
      for (const prop of opening.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || prop.name.getText() !== 'className' || !prop.initializer) continue;
        if (ts.isStringLiteral(prop.initializer) && /\bsr-only\b/.test(prop.initializer.text)) {
          return true;
        }
        if (ts.isJsxExpression(prop.initializer) && prop.initializer.expression) {
          const texts = extractStaticStrings(prop.initializer.expression);
          if (texts.some((text) => /\bsr-only\b/.test(text))) return true;
        }
      }
      return false;
    };

    const violations: string[] = [];

    for (const file of clientTsxFiles) {
      const relPath = path.relative(process.cwd(), file).replace(/\\/g, '/');
      if (relPath === 'src/client/lib/i18n.tsx') continue;

      const content = fs.readFileSync(file, 'utf8');
      const sourceFile = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

      const report = (node: ts.Node, kind: string, text: string) => {
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        violations.push(`${relPath}:${line + 1} [${kind}]: ${JSON.stringify(text.replace(/\s+/g, ' ').trim())}`);
      };

      const visit = (node: ts.Node, insideSrOnly: boolean) => {
        if (ts.isJsxText(node)) {
          const text = node.getText(sourceFile);
          if (hasDisallowedEnglish(text)) {
            report(node, insideSrOnly ? 'sr-only text' : 'JSX text', text);
          }
          return;
        }

        if (ts.isJsxAttribute(node)) {
          const attrName = node.name.getText(sourceFile);
          if (
            (attrName === 'title' || attrName === 'aria-valuetext' || attrName === 'valueText') &&
            node.initializer
          ) {
            if (ts.isStringLiteral(node.initializer)) {
              if (hasDisallowedEnglish(node.initializer.text)) {
                report(node, attrName, node.initializer.text);
              }
            } else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
              for (const str of extractStaticStrings(node.initializer.expression)) {
                if (hasDisallowedEnglish(str)) {
                  report(node, attrName, str);
                }
              }
            }
          }
        }

        if (ts.isJsxElement(node)) {
          const nextSrOnly = insideSrOnly || isSrOnlyElement(node.openingElement);
          if (nextSrOnly) {
            for (const child of node.children) {
              if (ts.isJsxExpression(child) && child.expression) {
                for (const str of extractStaticStrings(child.expression)) {
                  if (hasDisallowedEnglish(str)) {
                    report(child, 'sr-only expr', str);
                  }
                }
              }
            }
          }
          ts.forEachChild(node, (child) => visit(child, nextSrOnly));
          return;
        }

        ts.forEachChild(node, (child) => visit(child, insideSrOnly));
      };

      visit(sourceFile, false);
    }

    expect(
      violations,
      `Found hardcoded English UI strings in src/client/ (localize via useI18n().t()):\n${violations.join('\n')}`,
    ).toEqual([]);
  });
});
