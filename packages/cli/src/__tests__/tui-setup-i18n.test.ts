import { describe, expect, it } from "vitest";
import { buildAutoInitMessages, buildInteractiveSetupCopy, resolveSetupProvider, resolveSetupService } from "../tui/setup.js";

describe("tui setup i18n", () => {
  it("builds setup copy by default", () => {
    const copy = buildInteractiveSetupCopy("zh-CN");
    expect(copy.title).toBe("LLM Setup");
    expect(copy.subtitle).toContain("Configure your model provider");
    expect(copy.steps.provider).toBe("Provider");
    expect(copy.hints.provider).toContain("kkaiapi");
    expect(copy.hints.apiKey).not.toMatch(/kkaiapi/i);
    expect(copy.steps.scope).toBe("Save scope");
    expect(copy.scopeChoices.project).toBe("this directory");
  });

  it("builds localized auto-init messages", () => {
    expect(buildAutoInitMessages("山海", "zh-CN").initializing).toContain("Initializing project in 山海");
    expect(buildAutoInitMessages("harbor", "en").initialized).toContain("Project initialized");
  });

  it("uses Anthropic protocol for Kimi Code base URLs even when the user picked custom", () => {
    expect(resolveSetupProvider("custom", "https://api.kimi.com/coding")).toBe("anthropic");
    expect(resolveSetupProvider("openai", "https://api.kimi.com/coding/v1")).toBe("anthropic");
  });

  it("keeps kkaiapi as a service while using the OpenAI-compatible transport", () => {
    expect(resolveSetupProvider("kkaiapi", "https://api.kkaiapi.com/v1")).toBe("openai");
    expect(resolveSetupService("kkaiapi", "")).toBe("kkaiapi");
    expect(resolveSetupService("openai", "https://api.kkaiapi.com/v1")).toBe("kkaiapi");
  });
});
