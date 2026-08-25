import { describe, expect, it } from "vitest";
import type { BookConfig } from "../models/book.js";
import type { GenreProfile } from "../models/genre-profile.js";
import { buildSettlerSystemPrompt, buildSettlerUserPrompt } from "../agents/settler-prompts.js";

const BOOK: BookConfig = {
  id: "settler-prompt-book",
  title: "钟不撒谎",
  platform: "other",
  genre: "mystery",
  status: "active",
  targetChapters: 20,
  chapterWordCount: 2500,
  createdAt: "2026-08-15T00:00:00.000Z",
  updatedAt: "2026-08-15T00:00:00.000Z",
};

const GENRE: GenreProfile = {
  id: "mystery",
  name: "悬疑",
  language: "ko",
  chapterTypes: ["调查"],
  fatigueWords: [],
  numericalSystem: false,
  powerScaling: false,
  eraResearch: false,
  pacingRule: "",
  satisfactionTypes: [],
  auditDimensions: [],
};

describe("settler hook identity contract", () => {
  it("assigns semantic identity to the settler and keeps host admission structural", () => {
    const prompt = buildSettlerSystemPrompt(BOOK, GENRE, null, "ko");

    expect(prompt).toContain("dormant seeds semantically related to this chapter");
    expect(prompt).toContain("must reuse its existing hookId");
    expect(prompt).toContain("The host validates structure only");
    expect(prompt).not.toContain("由系统决定它是映射到旧 hook");
  });

  it("labels supplied hooks as active or semantically relevant dormant canon", () => {
    const prompt = buildSettlerUserPrompt({
      chapterNumber: 1,
      title: "慢了十一分钟",
      content: "孙玉珍抱钟进店。",
      currentState: "# 当前状态",
      ledger: "",
      hooks: "| H012 | deferred | 孙玉珍家座钟被回拨 |",
      chapterSummaries: "(文件尚未创建)",
      subplotBoard: "(文件尚未创建)",
      emotionalArcs: "(文件尚未创建)",
      characterMatrix: "(文件尚未创建)",
      volumeOutline: "# 第一卷",
    });

    expect(prompt).toContain("(active hooks + dormant seeds semantically related to this chapter)");
    expect(prompt).toContain("H012");
  });
});
