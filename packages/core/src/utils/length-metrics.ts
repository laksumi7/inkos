import type { LengthCountingMode, LengthSpec } from "../models/length-governance.js";

export type LengthLanguage = "ko" | "en";

const REFERENCE_TARGET = 2200;
const SOFT_RANGE_DELTA = 300;
const HARD_RANGE_DELTA = 600;

// Korean web-novel band (owner spec): target 5000자 -> acceptable 3000–7000,
// i.e. soft ±20%, hard ±40% of target. Proportional at every target size.

// Per-chapter length default in the book's native unit: Korean counts characters,
// English counts words. One cross-language number would mis-scale.
export const DEFAULT_CHAPTER_LENGTH_KO = 5000;
export const DEFAULT_CHAPTER_LENGTH_EN = 2000;

export function defaultChapterLength(language: LengthLanguage = "ko"): number {
  return language === "en" ? DEFAULT_CHAPTER_LENGTH_EN : DEFAULT_CHAPTER_LENGTH_KO;
}

export function countChapterLength(
  content: string,
  countingMode: LengthCountingMode,
): number {
  const normalized = stripMarkdownMetadata(content);

  if (countingMode === "en_words") {
    const words = normalized.match(/[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?/g);
    return words?.length ?? 0;
  }

  return normalized.replace(/\s+/g, "").length;
}

export function resolveLengthCountingMode(
  language: LengthLanguage = "ko",
): LengthCountingMode {
  return language === "en" ? "en_words" : "ko_chars";
}

export function formatLengthCount(
  count: number,
  countingMode: LengthCountingMode,
): string {
  return countingMode === "en_words" ? `${count} words` : `${count}자`;
}

export function buildLengthSpec(
  target: number,
  language: LengthLanguage = "ko",
): LengthSpec {
  const ko = resolveLengthCountingMode(language) === "ko_chars";
  const { softDelta: koSoft, hardDelta: koHard } = koRangeDeltas(target);
  const softDelta = ko ? koSoft : scaleRangeDelta(target, SOFT_RANGE_DELTA);
  const hardDelta = ko
    ? Math.max(koSoft, koHard)
    : Math.max(softDelta, scaleRangeDelta(target, HARD_RANGE_DELTA));
  const softMin = Math.max(1, target - softDelta);
  const softMax = target + softDelta;
  const hardMin = Math.max(1, target - hardDelta);
  const hardMax = target + hardDelta;

  return {
    target,
    softMin,
    softMax,
    hardMin,
    hardMax,
    countingMode: resolveLengthCountingMode(language),
  };
}

function scaleRangeDelta(target: number, referenceDelta: number): number {
  return Math.max(1, Math.floor((target * referenceDelta) / REFERENCE_TARGET));
}

/** Korean chapters use a wider owner-specified band: soft ±20%, hard ±40%. */
function koRangeDeltas(target: number): { softDelta: number; hardDelta: number } {
  return {
    softDelta: Math.max(1, Math.round(target * 0.2)),
    hardDelta: Math.max(1, Math.round(target * 0.4)),
  };
}

export function isOutsideSoftRange(
  count: number,
  spec: Pick<LengthSpec, "softMin" | "softMax">,
): boolean {
  return count < spec.softMin || count > spec.softMax;
}

export function isOutsideHardRange(
  count: number,
  spec: Pick<LengthSpec, "hardMin" | "hardMax">,
): boolean {
  return count < spec.hardMin || count > spec.hardMax;
}

function stripMarkdownMetadata(content: string): string {
  const lines = content.replace(/\r\n/g, "\n").replace(/^\uFEFF/, "").split("\n");
  const proseLines: string[] = [];
  let index = 0;

  if (lines[index]?.trim() === "---") {
    index += 1;
    while (index < lines.length && lines[index]?.trim() !== "---") {
      index += 1;
    }
    if (index < lines.length) {
      index += 1;
    }
  }

  let inFence = false;
  for (; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      continue;
    }
    if (/^#{1,6}\s+/.test(trimmed)) {
      continue;
    }
    if (trimmed === "---" || trimmed === "...") {
      continue;
    }

    proseLines.push(line);
  }

  return proseLines.join("\n");
}
