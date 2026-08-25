import { describe, expect, it } from "vitest";
import { stripAnsi } from "../tui/ansi.js";
import { buildStyledHelpSections, formatStyledStatusLines, intentToBadge } from "../tui/effects.js";

describe("tui effects i18n", () => {
  it("builds help sections (English-only copy)", () => {
    const zhSections = buildStyledHelpSections("zh-CN");
    const enSections = buildStyledHelpSections("en");

    expect(zhSections[0]?.title).toBe("Writing");
    expect(enSections[0]?.title).toBe("Writing");
  });

  it("renders intent badges and status labels", () => {
    expect(stripAnsi(intentToBadge("write_next", "zh-CN"))).toContain("WRITE");

    const lines = formatStyledStatusLines("zh-CN", {
      mode: "semi",
      bookId: "harbor",
      status: "writing",
      events: [{ kind: "task.started", detail: "Preparing chapter 3.", status: "running" }],
    });

    expect(lines.join("\n")).toContain("harbor");
  });
});
