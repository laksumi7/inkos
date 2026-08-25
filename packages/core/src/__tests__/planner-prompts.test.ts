import { describe, it, expect } from "vitest";
import {
  PLANNER_MEMO_SYSTEM_PROMPT_EN,
  PLANNER_MEMO_USER_TEMPLATE_EN,
  buildPlannerUserMessage,
  buildGoldenOpeningGuidance,
} from "../agents/planner-prompts.js";

const LENGTH_BUDGET = {
  target: 2200,
  softMin: 1900,
  softMax: 2500,
  hardMin: 1600,
  hardMax: 2800,
  unit: "자",
} as const;

describe("PLANNER_MEMO_SYSTEM_PROMPT_EN", () => {
  it("contains key mobile web-fiction craft phrases", () => {
    expect(PLANNER_MEMO_SYSTEM_PROMPT_EN).toContain("1 mainline + 1 subplot");
    expect(PLANNER_MEMO_SYSTEM_PROMPT_EN).toContain("Three-question check");
    expect(PLANNER_MEMO_SYSTEM_PROMPT_EN).toContain("Do NOT output YAML frontmatter");
    expect(PLANNER_MEMO_SYSTEM_PROMPT_EN).toContain("## Chapter goal");
    expect(PLANNER_MEMO_SYSTEM_PROMPT_EN).toContain("## Thread refs");
    expect(PLANNER_MEMO_SYSTEM_PROMPT_EN).toContain("## Scene and length budget");
    expect(PLANNER_MEMO_SYSTEM_PROMPT_EN).toContain("## Current task");
    expect(PLANNER_MEMO_SYSTEM_PROMPT_EN).toContain("## Do not");
  });

  it("is not accidentally empty", () => {
    expect(PLANNER_MEMO_SYSTEM_PROMPT_EN.length).toBeGreaterThan(500);
  });
});

describe("PLANNER_MEMO_USER_TEMPLATE_EN", () => {
  it("contains all placeholders", () => {
    const placeholders = [
      "{{chapterNumber}}",
      "{{previous_chapter_ending_excerpt}}",
      "{{recent_summaries}}",
      "{{current_arc_prose}}",
      "{{protagonist_matrix_row}}",
      "{{opponent_rows}}",
      "{{collaborator_rows}}",
      "{{relevant_threads}}",
      "{{recyclable_hooks}}",
      "{{isGoldenOpening}}",
      "{{lengthTarget}}",
      "{{lengthSoftMin}}",
      "{{lengthSoftMax}}",
      "{{lengthHardMin}}",
      "{{lengthHardMax}}",
      "{{lengthUnit}}",
      "{{book_rules_relevant}}",
    ];
    for (const ph of placeholders) {
      expect(PLANNER_MEMO_USER_TEMPLATE_EN).toContain(ph);
    }
  });
});

describe("buildPlannerUserMessage", () => {
  it("fills placeholders in order", () => {
    const out = buildPlannerUserMessage({
      chapterNumber: 12,
      previousChapterEndingExcerpt: "지난 화 마지막 구절 원문",
      recentSummaries: "| ch9 | ... |",
      currentArcProse: "7번 문 긴장 고조 중",
      protagonistMatrixRow: "| 아제 | 주인공 | ... |",
      opponentRows: "| 노리 | 대항자 | ... |",
      collaboratorRows: "| 소백 | 조력자 | ... |",
      relevantThreads: "- H03: 해독 안 된 편지\n- S004: 7번 문 이상",
      recyclableHooks: "(회수할 오래된 hook 없음 — 장부 깨끗)",
      isGoldenOpening: false,
      lengthBudget: LENGTH_BUDGET,
      bookRulesRelevant: "- 주인공 저능화 금지",
    });

    expect(out).toContain("# Chapter 12 memo request");
    expect(out).toContain("지난 화 마지막 구절 원문");
    expect(out).toContain("| ch9 | ... |");
    expect(out).toContain("7번 문 긴장 고조 중");
    expect(out).toContain("| 아제 | 주인공 | ... |");
    expect(out).toContain("| 노리 | 대항자 | ... |");
    expect(out).toContain("| 소백 | 조력자 | ... |");
    expect(out).toContain("- H03: 해독 안 된 편지");
    expect(out).toContain("- 주인공 저능화 금지");
    expect(out.includes("{{")).toBe(false);
  });

  it("translates isGoldenOpening true to yes", () => {
    const out = buildPlannerUserMessage({
      chapterNumber: 1,
      previousChapterEndingExcerpt: "",
      recentSummaries: "",
      currentArcProse: "",
      protagonistMatrixRow: "",
      opponentRows: "",
      collaboratorRows: "",
      relevantThreads: "",
      recyclableHooks: "",
      isGoldenOpening: true,
      lengthBudget: LENGTH_BUDGET,
      bookRulesRelevant: "",
    });
    expect(out).not.toContain("{{isGoldenOpening}}");
  });
});

// ---------------------------------------------------------------------------
// Phase 6.5 — Golden Opening Guidance prose
// ---------------------------------------------------------------------------

describe("buildGoldenOpeningGuidance", () => {
  it("emits slot prose for chapter 1 (confront core conflict)", () => {
    const out = buildGoldenOpeningGuidance(1, "ko");
    expect(out).toContain("Golden Opening Guidance");
    expect(out).toContain("Chapter 1");
    // Ch1 slot: throw protagonist into core conflict
    expect(out).toContain("core conflict");
    // Opening economy
    expect(out).toContain("three scenes");
    // Information layering
    expect(out).toContain("Information layering");
  });

  it("emits slot prose for chapter 2 (demonstrate the edge)", () => {
    const out = buildGoldenOpeningGuidance(2, "ko");
    expect(out).toContain("Chapter 2");
    expect(out).toContain("one concrete event");
  });

  it("emits slot prose for chapter 3 (lock the short-term goal)", () => {
    const out = buildGoldenOpeningGuidance(3, "ko");
    expect(out).toContain("Chapter 3");
    expect(out).toContain("short-term goal");
    expect(out).toContain("3-10 chapters");
  });

  it("emits en slot prose for chapter 1 with all three slot descriptions", () => {
    const out = buildGoldenOpeningGuidance(1, "en");
    expect(out).toContain("Golden Opening Guidance");
    expect(out).toContain("Chapter 1");
    expect(out).toContain("core conflict");
    expect(out).toContain("concrete event");
    expect(out).toContain("short-term goal");
  });

  it("returns empty string for ch>=4 in both languages", () => {
    expect(buildGoldenOpeningGuidance(4, "ko")).toBe("");
    expect(buildGoldenOpeningGuidance(5, "ko")).toBe("");
    expect(buildGoldenOpeningGuidance(4, "en")).toBe("");
    expect(buildGoldenOpeningGuidance(99, "en")).toBe("");
  });

  it("renders as cohesive prose, not a numbered or bulleted checklist", () => {
    const ko = buildGoldenOpeningGuidance(1, "ko");
    // Heading is allowed; body must not contain enumerated lines.
    expect(ko).not.toMatch(/^\s*1\.\s/m);
    expect(ko).not.toMatch(/^\s*-\s/m);
    expect(ko).not.toMatch(/^\s*\*\s/m);
  });

  it("buildPlannerUserMessage appends guidance for ch<=3 and omits it for ch>=4", () => {
    const base = {
      previousChapterEndingExcerpt: "",
      recentSummaries: "",
      currentArcProse: "",
      protagonistMatrixRow: "",
      opponentRows: "",
      collaboratorRows: "",
      relevantThreads: "",
      recyclableHooks: "",
      isGoldenOpening: false,
      lengthBudget: LENGTH_BUDGET,
      bookRulesRelevant: "",
    };

    const ch2 = buildPlannerUserMessage({ ...base, chapterNumber: 2 });
    expect(ch2).toContain("Golden Opening Guidance");
    expect(ch2).toContain("Chapter 2");

    const ch4 = buildPlannerUserMessage({ ...base, chapterNumber: 4 });
    expect(ch4).not.toContain("Golden Opening Guidance");
  });
});
