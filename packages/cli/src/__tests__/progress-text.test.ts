import { describe, expect, it } from "vitest";
import {
  formatImportCompletionLines,
  formatImportDiscoveryLine,
  formatImportResumeLine,
  formatWriteCompletionLines,
  formatWriteDoneLine,
  formatWriteStartLine,
} from "../progress-text.js";

describe("CLI progress text", () => {
  it("formats Chinese write progress lines", () => {
    expect(formatWriteStartLine("ko", 1, 3, "demo-book")).toBe('[1/3] "demo-book" 장 집필 중...');
    expect(formatWriteCompletionLines("ko", {
      chapterNumber: 7,
      title: "潮声夜渡",
      wordCount: 2345,
      passedAudit: false,
      revised: true,
      status: "audit-failed",
      issues: [
        { severity: "warning", category: "continuity", description: "时间线略有跳变" },
      ],
    })).toEqual([
      "  7장: 潮声夜渡",
      "  분량: 2345자",
      "  감수: 재검토 필요",
      "  자동 수정: 실행됨 (치명적 문제 해결됨)",
      "  상태: audit-failed",
      "  문제:",
      "    [warning] continuity: 时间线略有跳变",
      "",
    ]);
    expect(formatWriteDoneLine("ko")).toBe("완료.");
  });

  it("formats English write progress lines", () => {
    expect(formatWriteStartLine("en", 2, 5, "demo-book")).toBe('[2/5] Writing chapter for "demo-book"...');
    expect(formatWriteCompletionLines("en", {
      chapterNumber: 7,
      title: "Harbor Wake",
      wordCount: 2310,
      passedAudit: true,
      revised: false,
      status: "ready-for-review",
      issues: [],
    })).toEqual([
      "  Chapter 7: Harbor Wake",
      "  Length: 2310 words",
      "  Audit: PASSED",
      "  Status: ready-for-review",
      "",
    ]);
    expect(formatWriteDoneLine("en")).toBe("Done.");
  });

  it("formats Chinese import progress lines", () => {
    expect(formatImportDiscoveryLine("ko", 12, "demo-book")).toBe('12개의 장을 발견했습니다. "demo-book"(으)로 가져옵니다.');
    expect(formatImportResumeLine("ko", 8)).toBe("8장부터 이어서 가져옵니다.");
    expect(formatImportCompletionLines("ko", {
      importedCount: 12,
      totalCountLabel: "24000字",
      nextChapter: 13,
      bookId: "demo-book",
    })).toEqual([
      "Import complete:",
      "  Chapters imported: 12",
      "  Total length: 24000字",
      "  Next chapter number: 13",
      "",
      'Run "inkos write next demo-book" to continue writing.',
    ]);
  });

  it("formats English import progress lines", () => {
    expect(formatImportDiscoveryLine("en", 12, "demo-book")).toBe('Found 12 chapters to import into "demo-book".');
    expect(formatImportResumeLine("en", 8)).toBe("Resuming from chapter 8.");
    expect(formatImportCompletionLines("en", {
      importedCount: 12,
      totalCountLabel: "24000 words",
      nextChapter: 13,
      bookId: "demo-book",
    })).toEqual([
      "Import complete:",
      "  Chapters imported: 12",
      "  Total length: 24000 words",
      "  Next chapter number: 13",
      '',
      'Run "inkos write next demo-book" to continue writing.',
    ]);
  });
});
