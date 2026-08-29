import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantMessage, Model, Api } from "@mariozechner/pi-ai";
import { chatCompletion, type LLMClient } from "../llm/provider.js";
import { GEMMA4_FALLBACK_CHAIN, getFallbackChainForModel, isGemma4FallbackModel } from "../llm/fallback.js";

// 폴백 체인 테스트: 재귀 없음 / 전체 루프 5분 재시도 / 스킵 조건 / 키 없음 스킵.
// 네트워크는 치지 않는다 — pi-ai streamSimple을 모킹한다.

process.env.INKOS_LLM_TRANSIENT_RETRIES = "0"; // 재시도 백오프 없이 1회 시도
process.env.INKOS_FALLBACK_RETRY_WAIT_MS = "20";
process.env.INKOS_FALLBACK_MAX_PASSES = "2";

const mockStreamSimple = vi.fn();
const mockCompleteSimple = vi.fn();

vi.mock("@mariozechner/pi-ai", async (importOriginal) => {
  const original = await importOriginal<typeof import("@mariozechner/pi-ai")>();
  return {
    ...original,
    streamSimple: (...args: unknown[]) => mockStreamSimple(...args),
    completeSimple: (...args: unknown[]) => mockCompleteSimple(...args),
  };
});

const MOCK_USAGE = {
  input: 11,
  output: 7,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 18,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function makeAssistantMessage(text: string): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    api: "openai-completions" as Api,
    provider: "openai",
    model: "test-model",
    usage: MOCK_USAGE,
    stopReason: "stop",
    timestamp: Date.now(),
  };
}

function makeEventStream(events: Array<Record<string, unknown>>): AsyncIterable<Record<string, unknown>> {
  return {
    [Symbol.asyncIterator](): AsyncIterator<Record<string, unknown>> {
      let i = 0;
      return {
        async next() {
          if (i < events.length) return { value: events[i++]!, done: false };
          return { value: undefined as unknown as Record<string, unknown>, done: true };
        },
      };
    },
  };
}

function makeTextStream(text: string): AsyncIterable<Record<string, unknown>> {
  const msg = makeAssistantMessage(text);
  return makeEventStream([
    { type: "text_delta", delta: text, partial: msg },
    { type: "done", reason: "stop", message: msg },
  ]);
}

function makeErrorStream(message: string): AsyncIterable<Record<string, unknown>> {
  return {
    [Symbol.asyncIterator](): AsyncIterator<Record<string, unknown>> {
      return {
        async next() {
          throw new Error(message);
        },
      };
    },
  };
}

function makeGemmaClient(service: string, model: string, baseUrl: string, piProvider = "openai"): LLMClient {
  return {
    provider: "openai",
    service,
    configSource: "env",
    apiFormat: "chat",
    stream: true,
    _piModel: {
      id: model,
      name: model,
      api: "openai-completions",
      provider: piProvider,
      baseUrl,
      reasoning: false,
      input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 262144,
      maxTokens: 16384,
    } as Model<Api>,
    _apiKey: "primary-key",
    defaults: {
      temperature: 0.7,
      maxTokens: 16384,
      thinkingBudget: 0,
      extra: {},
    },
  };
}

async function captureError(task: Promise<unknown>): Promise<Error> {
  try {
    await task;
  } catch (error) {
    return error as Error;
  }
  throw new Error("Expected promise to reject");
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("gemma4 fallback chain", () => {
  beforeEach(() => {
    mockStreamSimple.mockReset();
    mockCompleteSimple.mockReset();
    process.env["GEMINI_API_KEY"] = "test-gemini-key";
    process.env["OPENROUTER_API_KEY"] = "test-openrouter-key";
    process.env["OLLAMA_API_KEY"] = "test-ollama-key";
  });

  afterEach(() => {
    delete process.env["GEMINI_API_KEY"];
    delete process.env["OPENROUTER_API_KEY"];
    delete process.env["OLLAMA_API_KEY"];
    delete process.env["GOOGLE_API_KEY"];
  });

  it("chain model IDs match the providers verified on 2026-08-29", () => {
    expect(GEMMA4_FALLBACK_CHAIN.map((t) => `${t.service}:${t.model}`)).toEqual([
      "google:gemma-4-31b-it",
      "openrouter:google/gemma-4-31b-it:free",
      "ollama:gemma4:31b",
    ]);
  });

  it("isGemma4FallbackModel matches every chain model id", () => {
    for (const target of GEMMA4_FALLBACK_CHAIN) {
      expect(isGemma4FallbackModel(target.model)).toBe(true);
    }
    expect(isGemma4FallbackModel("gemma4")).toBe(true);
    expect(isGemma4FallbackModel("qwen38")).toBe(false);
  });

  it("falls back aistudio -> openrouter -> ollama in order and returns the first success", async () => {
    // primary + openrouter + ollama 모두 429, google(aistudio) 폴백만 성공
    mockStreamSimple.mockImplementation((piModel: Model<Api>) => {
      if (piModel.provider === "google") return makeTextStream("fallback-ok");
      return makeErrorStream("429 Too Many Requests");
    });

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    const result = await chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }]);

    expect(result.content).toBe("fallback-ok");
    const providers = mockStreamSimple.mock.calls.map((c) => (c[0] as Model<Api>).provider);
    expect(providers).toEqual(["openai", "google"]);
  });

  it("continues to the next provider when a target fails transiently", async () => {
    // google/openrouter 429, ollama 성공
    mockStreamSimple.mockImplementation((piModel: Model<Api>) => {
      if (piModel.provider === "ollama") return makeTextStream("ollama-ok");
      return makeErrorStream("429 Too Many Requests");
    });

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    const result = await chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }]);

    expect(result.content).toBe("ollama-ok");
    const providers = mockStreamSimple.mock.calls.map((c) => (c[0] as Model<Api>).provider);
    expect(providers).toEqual(["openai", "google", "openrouter", "ollama"]);
  });

  it("does NOT retry the whole chain when every target fails with a permanent error", async () => {
    // primary는 transient(429)로 실패해야 체인이 발동하고, 타깃들이 401이면 재루프 없이 종료
    mockStreamSimple.mockImplementation((piModel: Model<Api>) => {
      if (piModel.baseUrl.includes("writer.example")) return makeErrorStream("429 Too Many Requests");
      return makeErrorStream("401 Unauthorized");
    });

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    await captureError(chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }]));

    // primary + 타깃 3개 = 4회, 재루프 없음 (설정성 오류는 대기해도 회복 안 됨)
    expect(mockStreamSimple).toHaveBeenCalledTimes(4);
  });

  it("retries the whole chain up to INKOS_FALLBACK_MAX_PASSES on transient failures", async () => {
    mockStreamSimple.mockImplementation(() => makeErrorStream("429 Too Many Requests"));

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    await captureError(chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }]));

    // primary 1회 + (타깃 3회 × 2 pass) = 7회 — primary는 체인 루프에서 재시도되지 않는다
    // (aistudio 프라이머리는 체인의 google 타깃이 동일 업스트림을 대행)
    expect(mockStreamSimple).toHaveBeenCalledTimes(7);
  });

  it("skips the chain target that equals the primary (service+model) without recursion", async () => {
    // primary가 aistudio 네이티브 클라이언트인 경우: google 타깃은 스킵, openrouter/ollama만
    mockStreamSimple.mockImplementation(() => makeErrorStream("429 Too Many Requests"));

    const client = makeGemmaClient(
      "google",
      "gemma-4-31b-it",
      "https://generativelanguage.googleapis.com/v1beta",
      "google",
    );
    await captureError(chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }]));

    // primary 1 + google 스킵 + (openrouter 1 + ollama 1) × 2 pass = 5회 — ping-pong 없음
    expect(mockStreamSimple).toHaveBeenCalledTimes(5);
    const baseUrls = mockStreamSimple.mock.calls.map((c) => (c[0] as Model<Api>).baseUrl);
    expect(baseUrls.every((u) => !u.includes("generativelanguage") || u === "https://generativelanguage.googleapis.com/v1beta")).toBe(true);
    // primary 다음 호출은 google이 아니라 openrouter여야 한다
    expect(baseUrls[1] ?? "").toContain("openrouter.ai");
  });

  it("does not fall back when the model is not gemma4", async () => {
    mockStreamSimple.mockImplementation(() => makeErrorStream("429 Too Many Requests"));

    const client = makeGemmaClient("custom", "qwen38", "https://writer.example/v1");
    await captureError(chatCompletion(client, "qwen38", [{ role: "user", content: "ping" }]));

    expect(mockStreamSimple).toHaveBeenCalledOnce();
  });

  it("does not fall back when retry is disabled (doctor probe)", async () => {
    mockStreamSimple.mockImplementation(() => makeErrorStream("429 Too Many Requests"));

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    await captureError(
      chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }], { retry: false }),
    );

    expect(mockStreamSimple).toHaveBeenCalledOnce();
  });

  it("falls back when onTextDelta is set but no delta was emitted (studio job path)", async () => {
    mockStreamSimple.mockImplementation((piModel: Model<Api>) => {
      if (piModel.provider === "google") return makeTextStream("job-path-fallback");
      return makeErrorStream("404 status code (no body)");
    });

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    const deltas: string[] = [];
    const result = await chatCompletion(
      client, "gemma-4-31b-it", [{ role: "user", content: "ping" }],
      { onTextDelta: (t) => deltas.push(t) },
    );

    // 요청 단위 실패(404)는 delta 방출 전이므로 폴백 허용, 성공 스트림의 delta만 UI로 흐른다
    expect(result.content).toBe("job-path-fallback");
    expect(deltas).toEqual(["job-path-fallback"]);
  });

  it("does NOT fall back when deltas were already emitted (mid-stream death)", async () => {
    // primary: delta 방출 후 사망 → 폴백하면 UI에 중복 텍스트 → 스킵
    mockStreamSimple.mockImplementation(() => makeEventStream([
      (() => { const msg = makeAssistantMessage(""); return { type: "text_delta", delta: "부분", partial: msg }; })(),
    ]));
    // 스트림이 delta 후 종료(done 없음) → PartialResponseError — 이는 폴백 대상 아님(빈 텍스트 아님)
    // 대신: done 없이 스트림 정상 종료 시나리오는 PartialResponseError를 던지므로,
    // onTextDelta && sawDelta 게이트를 검증하려면 예외 없이 실패하는 스트림이 필요하다.
    // 여기서는 스트림 에러(delta 방출 후 throw)를 쓴다.
    mockStreamSimple.mockReset();
    let emitted = false;
    mockStreamSimple.mockImplementation(() => ({
      [Symbol.asyncIterator](): AsyncIterator<Record<string, unknown>> {
        return {
          async next() {
            if (!emitted) { emitted = true; const msg = makeAssistantMessage(""); return { value: { type: "text_delta", delta: "부분 텍스트", partial: msg }, done: false }; }
            throw new Error("429 Too Many Requests");
          },
        };
      },
    }));

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    await captureError(
      chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }], { onTextDelta: () => {} }),
    );

    // delta가 이미 방출됨 → 폴백 없이 원 에러 (primary 1회만)
    expect(mockStreamSimple).toHaveBeenCalledOnce();
  });

  it("skips targets whose API key is missing and logs the skip", async () => {
    delete process.env["OPENROUTER_API_KEY"];
    delete process.env["OLLAMA_API_KEY"];
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    // 전부 실패시켜야 스킵 로그가 찍힌다 (성공 시 루프를 즉시 빠져나가므로)
    mockStreamSimple.mockImplementation(() => makeErrorStream("429 Too Many Requests"));

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    await captureError(chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }]));

    // 키 있는 google만 시도: primary 1회 + google 2 pass = 3회
    expect(mockStreamSimple).toHaveBeenCalledTimes(3);
    const warnText = warnSpy.mock.calls.map((args) => args.join(" ")).join("\n");
    expect(warnText).toContain("OPENROUTER_API_KEY not set");
    expect(warnText).toContain("OLLAMA_API_KEY not set");
    warnSpy.mockRestore();
  });

  it("falls back on empty stream response (usage=0+0)", async () => {
    mockStreamSimple.mockImplementation((piModel: Model<Api>) => {
      if (piModel.provider === "google") return makeTextStream("after-empty");
      // done만 있고 텍스트가 없는 스트림 → "LLM returned empty response from stream"
      const msg = makeAssistantMessage("");
      return makeEventStream([
        { type: "done", reason: "stop", message: msg },
      ]);
    });

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    const result = await chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }]);

    expect(result.content).toBe("after-empty");
  });

  it("falls back on bare 500 and 404 (no body) from aistudio (upstream instability)", async () => {
    // 1차 시도: 500 → google 폴백 성공
    mockStreamSimple.mockImplementationOnce(() => makeErrorStream("500 status code (no body)"))
      .mockImplementationOnce(() => makeTextStream("after-5xx-404"));

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    const result = await chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }]);
    expect(result.content).toBe("after-5xx-404");

    // 2차 시도: 404 (no body) → google 폴백 성공 (하베스트 3화 실패의 실측 원인)
    mockStreamSimple.mockReset();
    mockStreamSimple.mockImplementation((piModel: Model<Api>) => {
      if (piModel.provider === "google") return makeTextStream("after-404");
      return makeErrorStream("404 status code (no body)");
    });
    const result2 = await chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }]);
    expect(result2.content).toBe("after-404");
  });

  it("falls back on stream inactivity timeout (provider accepted but never streamed)", async () => {
    mockStreamSimple.mockImplementation((piModel: Model<Api>) => {
      if (piModel.provider === "google") return makeTextStream("after-hang");
      return makeErrorStream("LLM stream produced no event within 600000ms");
    });

    const client = makeGemmaClient("custom", "gemma-4-31b-it", "https://writer.example/v1");
    const result = await chatCompletion(client, "gemma-4-31b-it", [{ role: "user", content: "ping" }]);

    expect(result.content).toBe("after-hang");
  });

  it("resolveFallbackApiKey falls back to GOOGLE_API_KEY when GEMINI_API_KEY is absent", async () => {
    const { resolveFallbackApiKey } = await import("../llm/fallback.js");
    delete process.env["GEMINI_API_KEY"];
    process.env["GOOGLE_API_KEY"] = "google-alt-key";
    const googleTarget = GEMMA4_FALLBACK_CHAIN.find((t) => t.service === "google")!;
    expect(resolveFallbackApiKey(googleTarget)).toBe("google-alt-key");
  });
});
