/**
 * Google Gemini model policy for Value Prism (free-tier key).
 *
 * Advanced reasoning tasks cascade hydrogen -> 3.8 Flash -> 3.6 Flash and
 * finally land on 3.5 Flash Lite; simple tasks and the final fallback for
 * every task use 3.5 Flash Lite. Gate (Decisions API) and embedding calls
 * keep their dedicated models. `gemini-4-carbon` is not on the free tier
 * (0 RPD) and was removed when the forensic-audit feature was cut.
 * Legacy lines (gemini-2.5-*, gemini-2.0-*, gemini-1.5-*) stay blocked.
 */
export const ALLOWED_GEMINI_MODELS = [
  'gemini-decision-1',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-embedding-2',
] as const;

export type AllowedGeminiModel = (typeof ALLOWED_GEMINI_MODELS)[number];

/** Dedicated model for the zero-output-token materiality gate (Tier 0). */
export const GATE_MODEL: AllowedGeminiModel = 'gemini-decision-1';
/** Dedicated model for news triage, and the final fallback for every task. */
export const SIMPLE_MODEL: AllowedGeminiModel = 'gemini-3.5-flash-lite';
/** Dedicated model for semantic embeddings (Tier 4). */
export const EMBEDDING_MODEL: AllowedGeminiModel = 'gemini-embedding-2';
/** Advanced tasks try these in order until the daily (RPD) quota is spent. */
export const ADVANCED_MODEL_CHAIN: AllowedGeminiModel[] = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
];

/**
 * Free-tier rate limits per model (RPM requests/min, TPM input tokens/min,
 * RPD requests/day). RPD resets at midnight America/Los_Angeles.
 */
export const MODEL_RATE_LIMITS: Record<AllowedGeminiModel, { rpm: number; tpm: number; rpd: number }> = {
  'gemini-decision-1': { rpm: 200, tpm: 50_000, rpd: 10_000 },
  'gemini-3.5-flash-lite': { rpm: 15, tpm: 250_000, rpd: 500 },
  'gemini-4-hydrogen': { rpm: 5, tpm: 250_000, rpd: 20 },
  'gemini-3.8-flash': { rpm: 5, tpm: 250_000, rpd: 20 },
  'gemini-3.6-flash': { rpm: 5, tpm: 250_000, rpd: 20 },
  'gemini-embedding-2': { rpm: 100, tpm: 30_000, rpd: 1_000 },
};

const ALLOWED_MODEL_SET = new Set<string>(ALLOWED_GEMINI_MODELS);

export function assertAllowedGeminiModel(modelId: string): AllowedGeminiModel {
  if (!ALLOWED_MODEL_SET.has(modelId)) {
    throw new Error(
      `Disallowed Gemini model ID "${modelId}". Allowed models: ${ALLOWED_GEMINI_MODELS.join(', ')}`,
    );
  }
  return modelId as AllowedGeminiModel;
}
