import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig(({ mode }) => ({
	worker: {
		name: "value-prism",
		compatibilityDate: "2026-12-06",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "src/worker/index.ts",
		observability: {
			enabled: true,
			traces: {
				enabled: true,
			},
		},
		assets: {
			notFoundHandling: "single-page-application",
			// The worker intercepts every path: /api/* is handled by Hono, while non-API requests
			// are passed through to ASSETS with unknown SPA fallbacks rewritten to 404 + noindex
			// (Benchmark Track A2).
			runWorkerFirst: [
				"/*",
			],
		},
		domains: [
			"valueprism.yunyun.page",
		],
		triggers: [
			triggers.scheduled({
				schedule: "0 */6 * * *",
			}),
		],
		env: {
			// Runtime display flag only: the batch pipeline runs in GitHub Actions
			// (scripts/run-sync-direct.ts) with GitHub Secrets, so provider keys are
			// intentionally absent from the Worker.
			GEMINI_ENABLED: bindings.text("true"),
			// Fail-closed default: every mode except explicit `development` (Vite dev / E2E)
			// runs as production, because `.dev.vars` no longer overrides `bindings.text(...)`
			// under `@cloudflare/vite-plugin` v2.
			ENVIRONMENT: bindings.text(mode === "development" ? "development" : "production"),
			DB: bindings.d1({
				name: "value-prism-db",
				id: "3c791fe8-3189-4a54-a9d4-99eceea1c9ef",
			}),
			VALUE_PRISM_KV: bindings.kv({
				id: "c6d0c48cad6e41a7a4893cd3ec47b767",
			}),
			// Required so the Worker can delegate non-API requests to the asset layer via
			// `env.ASSETS` (both on Cloudflare and in Vite dev mode).
			ASSETS: bindings.assets(),
		},
	},
}));
