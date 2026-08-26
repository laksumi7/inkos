import { describe, it, expect } from "vitest";
import {
  buildLengthSpec,
  countChapterLength,
  defaultChapterLength,
  isOutsideHardRange,
  isOutsideSoftRange,
} from "../utils/length-metrics.js";

describe("length metrics", () => {
  it("counts Chinese chapter length using ko_chars", () => {
    expect(countChapterLength("他抬头看天。", "ko_chars")).toBe(6);
  });

  it("counts English chapter length using en_words", () => {
    expect(countChapterLength("He looked at the sky.", "en_words")).toBe(5);
  });

  it("defaults chapter length to the language-native unit", () => {
    expect(defaultChapterLength("ko")).toBe(5000);
    expect(defaultChapterLength("en")).toBe(2000);
    expect(defaultChapterLength()).toBe(5000);
  });

  it("counts prose only for markdown-shaped Chinese chapters", () => {
    const markdownChapter = [
      "---",
      "title: 第1章 归来",
      "---",
      "",
      "# 第1章 归来",
      "",
      "陈风抬头看天。",
    ].join("\n");

    expect(countChapterLength(markdownChapter, "ko_chars")).toBe("陈风抬头看天。".length);
  });

  it("builds a conservative length spec for Chinese chapters", () => {
    const spec = buildLengthSpec(2200, "ko");

    expect(spec).toEqual({
      target: 2200,
      softMin: 1760,
      softMax: 2640,
      hardMin: 1320,
      hardMax: 3080,
      countingMode: "ko_chars",
    });
  });

  it("builds a conservative length spec for English chapters", () => {
    const spec = buildLengthSpec(2200, "en");

    expect(spec.countingMode).toBe("en_words");
    expect(spec.softMin).toBe(1900);
    expect(spec.softMax).toBe(2500);
    expect(spec.hardMin).toBe(1600);
    expect(spec.hardMax).toBe(2800);
  });

  it("scales the conservative bands for smaller targets", () => {
    const spec = buildLengthSpec(220, "ko");

    expect(spec.softMin).toBe(176);
    expect(spec.softMax).toBe(264);
    expect(spec.hardMin).toBe(132);
    expect(spec.hardMax).toBe(308);
  });

  it("detects soft and hard range drift", () => {
    const spec = buildLengthSpec(2200, "ko");

    expect(isOutsideSoftRange(1700, spec)).toBe(true);   // < softMin 1760
    expect(isOutsideSoftRange(1800, spec)).toBe(false);
    expect(isOutsideSoftRange(2200, spec)).toBe(false);
    expect(isOutsideHardRange(1300, spec)).toBe(true);   // < hardMin 1320
    expect(isOutsideHardRange(1500, spec)).toBe(false);
    expect(isOutsideHardRange(2200, spec)).toBe(false);
  });

});
