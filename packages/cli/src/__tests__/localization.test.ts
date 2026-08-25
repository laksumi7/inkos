import { describe, it, expect } from "vitest";
import {
  formatAutoWriteAlreadyComplete,
  formatAutoWriteStart,
  formatBookCreateCreated,
  formatBookCreateCreating,
  formatBookCreateNextStep,
  formatDoctorHintBaseUrl,
  formatDoctorHintInvalidApiKey,
  formatDoctorHintModelName,
  formatDoctorHintOpenAiProbeExhausted,
  formatDoctorHintQuota,
  formatDoctorHintStreamRequirement,
  formatFanficInvalidModeError,
  formatImportCanonComplete,
  formatImportCanonStart,
  formatImportChaptersComplete,
  formatImportChaptersDiscovery,
  formatImportChaptersResume,
  formatListModelsEmpty,
  formatListModelsHeader,
  formatWriteNextComplete,
  formatWriteNextProgress,
  formatWriteNextResultLines,
  resolveCliLanguage,
} from "../localization.js";

const CHINESE_CHARS = /[一-鿿]/;

describe("CLI localization", () => {
  it("formats book-create summaries in both languages", () => {
    expect(formatBookCreateCreating("ko", "山河", "xuanhuan", "tomato"))
      .toBe('책 만드는 중: "山河" (xuanhuan / tomato)...');
    expect(formatBookCreateCreated("ko", "shan-he")).toBe("책 생성 완료: shan-he");
    expect(formatBookCreateNextStep("ko", "shan-he")).toBe("다음 단계: inkos write next shan-he");

    expect(formatBookCreateCreating("en", "Harbor", "other", "other"))
      .toBe('Creating book "Harbor" (other / other)...');
    expect(formatBookCreateCreated("en", "harbor")).toBe("Book created: harbor");
    expect(formatBookCreateNextStep("en", "harbor")).toBe("Next: inkos write next harbor");
  });

  it("formats write-next progress and result summaries in both languages", () => {
    expect(formatWriteNextProgress("ko", 1, 2, "shan-he"))
      .toBe('[1/2] "shan-he" 장 집필 중...');
    expect(formatWriteNextComplete("ko")).toBe("완료.");
    expect(formatWriteNextResultLines("ko", {
      chapterNumber: 3,
      title: "风雪夜",
      wordCount: 3200,
      status: "ready-for-review",
      revised: true,
      issues: [],
      auditPassed: true,
    })).toEqual([
      "  3장: 风雪夜",
      "  분량: 3200자",
      "  감수: 통과",
      "  자동 수정: 실행됨 (치명적 문제 해결됨)",
      "  상태: ready-for-review",
    ]);

    expect(formatWriteNextProgress("en", 2, 3, "harbor"))
      .toBe('[2/3] Writing chapter for "harbor"...');
    expect(formatWriteNextComplete("en")).toBe("Done.");
    expect(formatWriteNextResultLines("en", {
      chapterNumber: 4,
      title: "Cold Harbor",
      wordCount: 2200,
      status: "audit-failed",
      revised: false,
      issues: [{ severity: "critical", category: "continuity", description: "Mismatch" }],
      auditPassed: false,
    })).toEqual([
      "  Chapter 4: Cold Harbor",
      "  Length: 2200 words",
      "  Audit: NEEDS REVIEW",
      "  Status: audit-failed",
      "  Issues:",
      "    [critical] continuity: Mismatch",
    ]);
  });

  it("formats auto-write banners in both languages", () => {
    expect(formatAutoWriteStart("ko", "shan-he", 3, 10))
      .toBe('[shan-he] 자동 집필: 3장부터 10장까지 연속 작성 중...');
    expect(formatAutoWriteAlreadyComplete("ko", "shan-he", 12, 10))
      .toBe('[shan-he] 12장까지 작성됨 (목표 10장). 계속할 필요 없습니다.');

    expect(formatAutoWriteStart("en", "harbor", 3, 10))
      .toBe('Auto-writing "harbor": chapter 3 through chapter 10...');
    expect(formatAutoWriteAlreadyComplete("en", "harbor", 12, 10))
      .toBe('"harbor" already has 12 chapter(s) written (target: chapter 10). Nothing to do.');
  });

  it("formats import summaries with language-specific units and action hints", () => {
    expect(formatImportChaptersDiscovery("ko", 12, "shan-he"))
      .toBe('12개의 장을 발견했습니다. "shan-he"(으)로 가져옵니다.');
    expect(formatImportChaptersResume("ko", 5)).toBe("5장부터 이어서 가져옵니다.");
    expect(formatImportChaptersComplete("ko", {
      importedCount: 8,
      totalWords: 45678,
      nextChapter: 13,
      continueBookId: "shan-he",
    })).toEqual([
      "가져오기 완료:",
      "  가져온 장: 8",
      "  총 분량: 45678자",
      "  다음 장 번호: 13",
      "",
      '"inkos write next shan-he"으로 계속 집필하세요.',
    ]);

    expect(formatImportChaptersDiscovery("en", 10, "harbor"))
      .toBe('Found 10 chapters to import into "harbor".');
    expect(formatImportChaptersResume("en", 6)).toBe("Resuming from chapter 6.");
    expect(formatImportChaptersComplete("en", {
      importedCount: 10,
      totalWords: 18342,
      nextChapter: 11,
      continueBookId: "harbor",
    })).toEqual([
      "Import complete:",
      "  Chapters imported: 10",
      "  Total length: 18342 words",
      "  Next chapter number: 11",
      "",
      'Run "inkos write next harbor" to continue writing.',
    ]);
  });

  it("formats import-canon prompts in both languages", () => {
    expect(formatImportCanonStart("ko", "parent-book", "target-book"))
      .toBe('"parent-book"의 정전(캐논)을 "target-book"로 가져오는 중...');
    expect(formatImportCanonComplete("ko")).toEqual([
      "정전 가져오기 완료: story/parent_canon.md",
      "writer와 auditor가 외전 모드에서 이 파일을 자동 인식합니다.",
    ]);

    expect(formatImportCanonStart("en", "parent-book", "target-book"))
      .toBe('Importing canon from "parent-book" into "target-book"...');
    expect(formatImportCanonComplete("en")).toEqual([
      "Canon imported: story/parent_canon.md",
      "Writer and auditor will auto-detect this file for spinoff mode.",
    ]);
  });
});

describe("resolveCliLanguage environment fallback", () => {
  it("prefers the explicit language over any environment variable", () => {
    expect(resolveCliLanguage("en", { INKOS_LOCALE: "ko_KR" })).toBe("en");
    expect(resolveCliLanguage("ko", { INKOS_LOCALE: "en", LANG: "en_US.UTF-8" })).toBe("ko");
  });

  it("reads INKOS_LOCALE before the system locale variables", () => {
    expect(resolveCliLanguage(undefined, { INKOS_LOCALE: "en", LANG: "ko_KR.UTF-8" })).toBe("en");
    expect(resolveCliLanguage(undefined, { INKOS_LOCALE: "ko-KR", LC_ALL: "en_US.UTF-8" })).toBe("ko");
  });

  it("falls back to LC_ALL, then LC_MESSAGES, then LANG", () => {
    expect(resolveCliLanguage(undefined, { LC_ALL: "en_US.UTF-8" })).toBe("en");
    expect(resolveCliLanguage(undefined, { LC_MESSAGES: "en_GB.UTF-8" })).toBe("en");
    expect(resolveCliLanguage(undefined, { LANG: "en_US.UTF-8" })).toBe("en");
    expect(resolveCliLanguage(undefined, { LANG: "ko_KR.UTF-8" })).toBe("ko");
  });

  it("lets an unrecognized explicit language fall through to the environment", () => {
    expect(resolveCliLanguage("fr", { LANG: "en_US.UTF-8" })).toBe("en");
  });

  it("defaults to ko when nothing is set or the locale is unrecognized", () => {
    expect(resolveCliLanguage(undefined, {})).toBe("ko");
    expect(resolveCliLanguage(undefined, { LANG: "C" })).toBe("ko");
    expect(resolveCliLanguage("fr", {})).toBe("ko");
  });
});

describe("config list-models localization", () => {
  it("formats the empty-result error in both languages", () => {
    expect(formatListModelsEmpty("ko", "deepseek"))
      .toBe("deepseek: 사용 가능한 모델이 없습니다 (--api-key, --base-url 필요할 수 있음)");
    expect(formatListModelsEmpty("en", "deepseek"))
      .toBe("No models available for deepseek (you may need --api-key and --base-url)");
  });

  it("formats the model-count header in both languages", () => {
    expect(formatListModelsHeader("ko", "deepseek", 3)).toBe("deepseek: 모델 3개");
    expect(formatListModelsHeader("en", "deepseek", 3)).toBe("deepseek: 3 model(s)");
  });
});

describe("doctor hint localization", () => {
  it("keeps Korean hints for ko", () => {
    expect(formatDoctorHintQuota("ko"))
      .toBe("API Key가 올바른지, 모델을 사용할 수 있는지, 계정 잔액/쿼터가 충분한지 확인하세요.");
    expect(formatDoctorHintBaseUrl("ko")).toContain("INKOS_LLM_BASE_URL");
    expect(formatDoctorHintStreamRequirement("ko")).toContain("stream");
    expect(formatDoctorHintModelName("ko")).toContain("INKOS_LLM_MODEL");
    expect(formatDoctorHintInvalidApiKey("ko")).toContain("INKOS_LLM_API_KEY");
    expect(formatDoctorHintOpenAiProbeExhausted("ko")).toContain("chat/responses");
  });

  it("emits pure English hints for en", () => {
    const hints = [
      formatDoctorHintQuota("en"),
      formatDoctorHintOpenAiProbeExhausted("en"),
      formatDoctorHintBaseUrl("en"),
      formatDoctorHintStreamRequirement("en"),
      formatDoctorHintModelName("en"),
      formatDoctorHintInvalidApiKey("en"),
    ];
    for (const hint of hints) {
      expect(hint).not.toMatch(CHINESE_CHARS);
    }
    expect(formatDoctorHintBaseUrl("en")).toContain("INKOS_LLM_BASE_URL");
    expect(formatDoctorHintModelName("en")).toContain("INKOS_LLM_MODEL");
    expect(formatDoctorHintInvalidApiKey("en")).toContain("INKOS_LLM_API_KEY");
    expect(formatDoctorHintStreamRequirement("en")).toContain("stream=true");
  });
});

describe("fanfic error localization", () => {
  it("builds bilingual error messages", () => {
    const invalidMode = formatFanficInvalidModeError("xx");
    expect(invalidMode).toContain('Invalid fanfic mode: "xx"');
  });
});
