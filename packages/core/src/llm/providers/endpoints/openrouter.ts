/**
 * OpenRouter
 *
 * - 官网：https://openrouter.ai/
 * - 控制台 / API key：https://openrouter.ai/keys
 * - 模型广场：https://openrouter.ai/models
 * - API 文档：https://openrouter.ai/docs/api-reference/overview
 * - 模型列表 JSON：https://openrouter.ai/api/v1/models
 *
 * 聚合所有主流家 (Anthropic / OpenAI / Google / xAI / Meta 等) 的统一入口。
 * 350+ 模型，bank 只列最常用的；完整清单用户侧 live /models probe。
 */
import type { InkosEndpoint } from "../types.js";

export const OPENROUTER: InkosEndpoint = {
  id: "openrouter",
  label: "OpenRouter",
  group: "aggregator",
  api: "openai-responses",
  baseUrl: "https://openrouter.ai/api/v1",
  // openrouter/auto 是 OpenRouter 官方的自动路由入口，长期存在；
  // 具体模型 id（如 google/gemma-2-9b-it:free）会随上游下架失效（issue #300）。
  checkModel: "openrouter/auto",
  temperatureRange: [0, 2],
  defaultTemperature: 0.7,
  writingTemperature: 1,
  // 2026-08-29 owner directive: catalog pruned to `:free` variants only — one
  // entry per model family (largest/newest). Owner adds paid/exotic ids manually.
  // Full list is still available via the live /models probe in the UI.
  models: [
    { id: "openrouter/auto", maxOutput: 4096, contextWindowTokens: 2000000, enabled: true },
    // default Studio model (owner directive 2026-08-29)
    { id: "nvidia/nemotron-3-ultra-550b-a55b:free", maxOutput: 16384, contextWindowTokens: 262144, enabled: true },
    // writer fallback chain target
    { id: "google/gemma-4-31b-it:free", maxOutput: 16384, contextWindowTokens: 262144, releasedAt: "2026-04-02" },
    { id: "qwen/qwen3-235b-a22b:free", maxOutput: 4096, contextWindowTokens: 131072 },
    { id: "deepseek/deepseek-r1-0528:free", maxOutput: 4096, contextWindowTokens: 163840, releasedAt: "2025-05-28" },
    { id: "deepseek/deepseek-chat-v3-0324:free", maxOutput: 4096, contextWindowTokens: 163840 },
    { id: "tngtech/deepseek-r1t-chimera:free", maxOutput: 4096, contextWindowTokens: 163840 },
    { id: "thudm/glm-4-32b:free", maxOutput: 4096, contextWindowTokens: 32000 },
  ],
};
