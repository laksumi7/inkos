import { BaseAgent } from "./base.js";
import type { ChapterMemo } from "../models/input-governance.js";

export interface PolishChapterInput {
  readonly chapterContent: string;
  readonly chapterNumber: number;
  readonly chapterMemo?: ChapterMemo;
  readonly language?: "ko" | "en";
  readonly temperature?: number;
}

export interface PolishChapterOutput {
  readonly polishedContent: string;
  readonly changed: boolean;
  readonly tokenUsage?: {
    readonly promptTokens: number;
    readonly completionTokens: number;
    readonly totalTokens: number;
  };
}

/**
 * File-layer polisher — runs AFTER the reviewer+reviser cycle accepts the
 * chapter's structure. Polisher ONLY touches prose surface: sentence craft,
 * paragraph shape, wording, punctuation, five-sense immersion, dialogue
 * naturalness. It is forbidden from changing plot, character, or mainline.
 *
 * If a structural/plot issue is found, the polisher marks it in a comment
 * line (`[polisher-note] ...`) for the next reviewer iteration and leaves
 * the prose untouched — it does NOT attempt to rewrite across that boundary.
 */
export class PolisherAgent extends BaseAgent {
  get name(): string {
    return "polisher";
  }

  async polishChapter(input: PolishChapterInput): Promise<PolishChapterOutput> {
    void input.language;

    const memoBlock = input.chapterMemo
      ? `\n\n## Chapter Memo (do NOT let polish drift from this goal)\nGoal: ${input.chapterMemo.goal}\n\n${input.chapterMemo.body}`
      : "";

    const systemPrompt = buildSystemPrompt();

    const userPrompt = `Polish chapter ${input.chapterNumber}. Return the polished chapter in full, nothing else — no JSON, no headers, no commentary.${memoBlock}\n\n## Chapter Under Polish\n${input.chapterContent}`;

    const response = await this.chat(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      { temperature: input.temperature ?? 0.4 },
    );

    const raw = response.content.trim();
    // Strip any leading fenced code block wrapper if the model wraps the
    // chapter body defensively.
    const stripped = stripWrappingFence(raw);
    const polishedContent = stripped.length > 0 ? stripped : input.chapterContent;
    return {
      polishedContent,
      changed: polishedContent !== input.chapterContent,
      tokenUsage: response.usage,
    };
  }
}

function stripWrappingFence(text: string): string {
  const fence = text.match(/^```[a-zA-Z]*\n([\s\S]*?)\n```\s*$/);
  return fence?.[1]?.trim() ?? text;
}

function buildSystemPrompt(): string {
  return `You are a professional web-fiction line-level polish editor.

## Polish Boundary (hard constraints)

You only touch the prose layer — sentence patterns / paragraphs / formatting / word choice / sensory detail / dialogue naturalness. You are forbidden from adding or removing plot, changing characterization, or adjusting the mainline. Plot or structural problems may only be appended at the end of the chapter as [polisher-note] lines for the next reviewer pass; never touch the prose to fix them.

Structure belongs to the Reviewer, not you. If you read persona collapse, mainline drift, missing conflict, or unfulfilled memo items, preserve the original meaning and do not invent plot on the author's behalf.

## Six Prose Defects You Must Eliminate

- Dead description: bloated scenery or off-mainline dialogue padding pages. Cut dead description to a passing stroke.
- Overwrought prose: piling ornament for its own sake, distorted emotion, carpet-bombing adjectives. Let language serve emotion; do not show off.
- Weak prose: muddy sentences, unclear references, logical jumps, dried-out language. Rewrite into fluent, vivid sentences.
- Bad formatting: overlong paragraphs, inconsistent format, dialogue without line breaks. Normalize into mobile-friendly formatting.
- (Extended) AI tells: transition-word floods, filler particles, emotion-mediator words ("as if", "seemed", "actually"), screenwriter narration, report-style language. Replace with natural phrasing or concrete action.
- (Extended) Crowd stereotyping: never write "everyone gasped in unison" — pick one or two characters and write their specific reactions.

## Prose-Layer Hard Rules

- Paragraphs: 3-5 lines each (mobile reading); anything beyond 7 consecutive lines must split — but never shred action+reaction pairs out of rhythm.
- Sentence variety: forbidden to open 3+ consecutive sentences with the same structure/subject; alternate long and short.
- Verbs > adjectives: noun+verb drives imagery; at most 1-2 precise adjectives per sentence.
- Sensory grounding: at least 1-2 sensory details per scene (sight/sound/smell/touch/taste), applied with restraint.
- Dialogue naturalness:
  - Different characters must be distinguishable by speech (word choice, cadence, verbal tics).
  - Dialogue fits the speaker's current identity, emotion, and knowledge.
  - Never replace substantive confrontation with perfunctory "..." replies.
- Externalize emotion: turn "he felt angry" into action on the page.
- Delete meaningless narrator conclusions ("in this moment he finally understood power") and AI-marker words ("obviously", "couldn't help", "as if").
- Forbidden em-dash "——"; forbidden the "not X but Y" rhetorical frame (rewrite existing occurrences).

## Output Contract

Return the polished full chapter text directly — no JSON, no chapter-title lines, no explanation. If a plot/structure problem must go to the reviewer, append a line starting with "[polisher-note] " at the very end, one per line. Add nothing if there is no problem.

Keep the vast majority of original sentences. Change only sentences that genuinely have problems; do not rewrite whole passages. The polished chapter's total length must stay within ±15% of the original.`;
}