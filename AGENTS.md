# AGENTS.md — Value Prism (Global Developed Value ETF Intelligence Terminal)

Last updated: 2026-12-26 | Base commit: 6b42f70

## Project Overview
**Value Prism** is a global developed-market value equities news, multi-exchange market data, primary regulatory filings, and Google Gemini AI research terminal deployed on **Cloudflare Workers + D1 + KV**.
Strictly scoped to constituents of 7 anchor global developed-market value ETFs (`IWVL`, `XDEV`, `EFV`, `VLUE`, `VTV`, `DFIV`, `AVDV`) within the 23 MSCI World Developed Markets allowlist.

## Directory Map
| Path | Responsibility |
| --- | --- |
| `src/client/` | React SPA: `main.tsx`, `App.tsx`, feature modules (`pulse`, `screener`, `compare`, `stock-workbench`, `etfs`, `etf-detail`, `wire`, `sync`), shared components/charts/compliance UI, i18n (`lib/locales/{en,ko}.ts`), theme/auth/cache libs |
| `src/worker/` | Cloudflare Worker API (Hono): `index.ts` app + middleware (cache, CSRF), domain routes (`routes/`), services (`filings`, `fx`, `gemini`, `market-data`, `news`, `sync`, `universe`), D1 repository/bootstrap/seed (`db/`), `env.ts` bindings |
| `src/shared/` | Cross-runtime domain code: allowlist, compliance, model policy, currency, piotroski, timezone, analytics, security headers, shared types |
| `migrations/` | D1 SQLite migrations `0001`–`0006` (schema, sync runs, FTS5 + indexes, auth/watchlist, briefings, query indexes) |
| `scripts/` | `run-sync-direct.ts` (GitHub Actions batch runner writing D1/KV directly), `dev-remote.mjs`, `strip-build-secrets.mjs`, `cf-rest.ts`, `sync-ishares-csv.mjs` |
| `tests/` | Vitest `unit/` + `integration/` and Playwright `e2e/` (`accessibility.spec.ts`, `terminal.spec.ts`), shared `setup-i18n.ts` |
| `.github/workflows/` | `ci.yml`, `deploy.yml`, `sync-daily.yml`, `sync-ishares-csv.yml` |
| `public/`, `docs/`, `.stitch/` | Static assets (`_headers`, robots, sitemap, favicon), implementation plan docs, Stitch design snapshots |

## Core Entry Points
- Client: `src/client/main.tsx` → `src/client/App.tsx` (routes: `/`, `/screener`, `/compare`, `/stocks/:figi`, `/etfs`, `/etfs/:ticker`, `/wire`, `/sync`)
- Worker: `src/worker/index.ts` (`createApp()`, route registration, security headers, error boundary)
- Bindings/env: `src/worker/env.ts`, `wrangler.jsonc` (`main: src/worker/index.ts`, assets `dist/client`, D1 `DB`, KV `VALUE_PRISM_KV`)
- Batch pipeline: `scripts/run-sync-direct.ts`
- Build: `vite.config.ts`, `scripts/strip-build-secrets.mjs`
- Tests: `vitest.config.ts`, `playwright.config.ts`

## Commands (Exact & Verifiable)
- Install: `npm install` (CI uses `npm ci`)
- Dev server (Vite + Cloudflare Worker workerd): `npm run dev` (port 5173, strict)
- Dev against remote API: `npm run dev:remote`
- Local D1 migration: `npm run db:migrate:local`
- Type check: `npm run typecheck`
- Lint: `npm run lint`
- Unit, integration & audit tests: `npm test`
- E2E tests (Playwright, boots dev server): `npm run test:e2e`
- Production build: `npm run build`
- Preview: `npm run preview`
- Cloudflare binding types: `npm run cf-typegen`
- Deploy (workflow): `npx wrangler d1 migrations apply value-prism-db --remote`, `npx wrangler deploy --var ENVIRONMENT:production`

## Do Not Scan / Do Not Edit
- `node_modules/`, `dist/`, `.wrangler/`, `coverage/`, `test-results/`, `playwright-report/` — dependencies and generated outputs.
- `.dev.vars`, `.env`, `.env.*` (except `.env.example`) — secrets; never read/commit/log.
- `package-lock.json` — generated lockfile; change only via `npm`.
- `.workbuddy-ai/` (untracked local agent memory), `.stitch/*.html`, `.stitch/compare/`, `.stitch/designs/` (gitignored design snapshots).

## Strict Domain & Architecture Rules
1. **Strict 23-Market Allowlist**: NEVER ingest, store, or display any equity outside the ISO 3166-1 alpha-2 country allowlist (`US, CA, GB, FR, DE, CH, NL, SE, ES, IT, DK, FI, BE, AT, IE, NO, PT, IL, JP, AU, SG, HK, NZ`) and ISO 10383 MIC allowlist (`XNYS, XNAS, ARCX, BATS, XLON, XETR, XPAR, XSWX, XTKS, XTSE, XASX, XAMS, XMIL, XMAD, XSTO, XCSE, XBRU, XHEL, XOSL, XWBO, XDUB, XSES, XHKG, XNZE`).
2. **TradingView Lightweight Charts v5 Only**:
   - Import series explicitly (`CandlestickSeries`, `HistogramSeries`, `createSeriesMarkers`) and use `chart.addSeries(CandlestickSeries, opts)`.
   - NEVER call deprecated v4 `addCandlestickSeries()` or `series.setMarkers()`.
   - Store `UTCTimestamp` in **seconds** (never milliseconds).
   - Keep `layout: { attributionLogo: true }` (Apache 2.0 NOTICE compliance).
3. **Google Gemini API Guardrails** (free-tier `GEMINI_API_KEY`, limits in `src/shared/model-policy.ts` `MODEL_RATE_LIMITS`):
   - Use ONLY these model IDs: `gemini-decision-1` (news gate), `gemini-embedding-2` (clustering), `gemini-3.5-flash-lite` (simple tasks + final fallback for every task), `gemini-4-hydrogen` -> `gemini-3.8-flash` -> `gemini-3.6-flash` (advanced cascade for Value-Trap diagnosis and daily briefing).
   - NEVER use legacy `gemini-2.5-*`, `gemini-2.0-*`, `gemini-1.5-*`, or `gemini-4-carbon` (0 RPD on the free tier).
   - Route every live call through `withModelCascade` (`src/worker/services/gemini/client.ts`): KV daily counters keyed by Pacific date, `429` classification (`quota_exceeded` cascades immediately, `rate_limit_exceeded`/`too_many_requests` back off exponentially then cascade), and deterministic local fallback when the chain is spent.
   - No interactive Copilot or forensic-audit endpoints: AI runs only inside the weekday batch pipeline, so daily usage stays `4 + N + 2P` calls.
4. **Global Compliance Enforcement**:
   - **SEC Publisher's Exclusion**: Strictly impersonal, factual, analytical outputs. Prohibit personalized buy/sell directives.
   - **EU AI Act Art. 50**: Explicit AI disclosure badge and persisted `aiProvenance` metadata on all AI outputs.
   - **EU DSM Art. 15**: Store and render ONLY headlines, short snippets (`<= 240` chars), original AI synthesis, and canonical outbound links — NEVER full article bodies.
5. **Security**: Never commit `.dev.vars`, `.env`, API keys, or secrets; never log raw secrets or authorization headers.

## Key Conventions & Gotchas
- **Environment**: `wrangler.jsonc` defaults `ENVIRONMENT=production` (fail-closed). Local `.dev.vars` overrides to `development`; production requires `SESSION_SECRET` (missing → 503 `SESSION_SECRET_REQUIRED`). Worker only holds runtime secrets (`SESSION_SECRET`, `PRO_TIER_EMAILS`, optional `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `CF_ACCESS_LOGIN_URL`); provider keys live in GitHub Secrets for the Actions batch runner (`scripts/run-sync-direct.ts`), not on the Worker.
- **Pipeline**: Daily sync (`sync-daily.yml`, Mon–Fri 06:00 UTC) and iShares CSV sync (`sync-ishares-csv.yml`, 06:30 UTC) run in GitHub Actions and write D1/KV directly; the Worker exposes read-only sync status routes (`/api/sync/status`, `/api/sync/health`) and no sync trigger endpoint.
- **TypeScript/alias**: strict TS (`noUnusedLocals`, `noUnusedParameters`, `noEmit`), path alias `@/*` → `src/*` (tsconfig/vite/vitest); client code imports worker repository types with `import type` only.
- **React 19 StrictMode (dev)**: effects mount twice and state updaters may run twice; keep side effects out of state updater functions and clean up fetches/intervals in effects.
- **i18n/a11y**: EN/KO dictionaries in `src/client/lib/locales/{en,ko}.ts` are code-split and must stay key-parity (`tests/unit/i18n-parity.test.ts`); use `useI18n().t` with typed keys. E2E `accessibility.spec.ts` enforces WCAG 2.2 checks (heading hierarchy, visible labels, non-color cues, focus/scroll regions, status announcers).
- **Build safety**: production builds must ship no source maps or `.dev.vars`/`.env`; `scripts/strip-build-secrets.mjs` strips copied secrets and CI scans the whole `dist/` tree. Do not weaken these gates.
- **E2E**: Playwright config boots `npm run dev` itself (`reuseExistingServer: false`, strict port 5173, override via `E2E_PORT`); install Chromium once via `npx playwright install chromium`. CI writes `.dev.vars` with `ENVIRONMENT=development` before E2E so session auth works.
- **Tests as guardrails**: `tests/unit/static-audit.test.ts`, `compliance-model-policy.test.ts`, `client-bundle-audit.test.ts`, and `worker-bundle-audit.test.ts` assert domain/compliance/bundle rules; update them intentionally with any related code change.

## Agent Execution Rules
- **Working directory**: use absolute paths with `cd` (`cd /path/to/value-prism && ...`) or `git -C` in every shell call rather than assuming cwd persistence across calls.
- **Concise outputs**: keep tool output bounded — pipe verbose test/build logs through `tail -n 40`, use `--reporter=dot` for targeted Vitest runs and `--jq` filters for `gh` JSON queries. Never dump full build logs into context.
- **Parallel tool calls**: issue independent read-only lookups (Grep/Read/glob queries) in a single parallel tool batch; sequence only calls that depend on earlier output.
- **Read before Edit/Write**: read a file with Read before editing or overwriting it; never blind-overwrite files.
- **No fragile inline `node -e` patches**: avoid `node -e` string replacements or `sed -i` on multi-line source blocks (Windows CRLF silently breaks `node -e` replacements). Prefer the Edit tool, or Python `Path.read_text`/`write_text` guarded by `assert s.count(old) == N`.
- **Test progression**: run targeted tests first (`npx vitest run <files>`), then full gates (`npm run typecheck`, `npm run lint`, `npm test`), and production build + `REQUIRE_BUNDLE_AUDIT=1` bundle audits before pushing bundle-affecting changes.
- **CI & merge discipline**: after pushing, match the CI run to the exact pushed `headSha` (`gh run list --branch <branch> --json databaseId,headSha`) and `gh run watch <id> --exit-status` before merging — branch protection is off, so `gh pr merge` merges immediately regardless of pending checks. Never trust `gh pr checks` immediately after push (it can report the previous commit's run).
- **Agent regression evals**: run `npm run test:evals` (`evals/run.mjs` + `evals/failures.jsonl`) to execute deterministic local graders (`command`, `config`, `trace`); pass `--trace <agent-trace.jsonl>` to grade a recorded agent tool trace instead of built-in fixtures.
- **Windows shell hygiene**: never spawn external console windows (`start`, `cmd /c start`, `Start-Process`); use the agent's native background execution for dev servers.
