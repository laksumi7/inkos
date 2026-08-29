/**
 * Gemma 4 31B fallback chain: aistudio (google) -> openrouter:free -> ollama cloud
 * 주인님 지정 무료 체인. heretic 여부 무관, 모두 31B.
 */

export interface FallbackTarget {
  readonly service: string;
  readonly model: string;
  readonly apiKeyEnv: string;
  readonly baseUrl?: string; // override (ollama cloud)
  readonly label: string;
}

export const GEMMA4_FALLBACK_CHAIN: readonly FallbackTarget[] = [
  {
    service: "google",
    model: "gemma-4-31b-it",
    apiKeyEnv: "GEMINI_API_KEY",
    label: "aistudio",
  },
  {
    service: "openrouter",
    model: "google/gemma-4-31b-it:free",
    apiKeyEnv: "OPENROUTER_API_KEY",
    label: "openrouter:free",
  },
  {
    service: "ollama",
    model: "gemma4:31b", // Ollama Cloud 실측 검증 ID (2026-08-29, /v1/models)
    apiKeyEnv: "OLLAMA_API_KEY",
    baseUrl: "https://ollama.com/v1",
    label: "ollama-cloud",
  },
] as const;

export function isGemma4FallbackModel(model: string): boolean {
  const lower = model.toLowerCase();
  return (
    lower.includes("gemma-4-31b") ||
    lower.includes("gemma4-31b") ||
    lower.includes("gemma4:31b") ||
    lower === "gemma4" ||
    lower === "gemma-4-31b-it"
  );
}

export function getFallbackChainForModel(model: string): readonly FallbackTarget[] | null {
  if (!isGemma4FallbackModel(model)) return null;
  return GEMMA4_FALLBACK_CHAIN;
}

export function resolveFallbackApiKey(target: FallbackTarget): string | null {
  const direct = process.env[target.apiKeyEnv];
  if (direct) return direct;
  if (target.service === "google" && process.env["GOOGLE_API_KEY"]) return process.env["GOOGLE_API_KEY"]!;
  return null;
}
