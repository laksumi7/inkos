import { BaseAgent } from "./base.js";
import { koFoundationDirective } from "./ko-output-directives.js";
import type { BookConfig, FanficMode } from "../models/book.js";
import type { GenreProfile } from "../models/genre-profile.js";
import { readGenreProfile } from "./rules-reader.js";
import { writeFile, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { renderHookSnapshot } from "../utils/memory-retrieval.js";
import {
  shouldPromoteHook,
  type PromotionContext,
  type VolumeBoundary,
} from "../utils/hook-promotion.js";
import type { StoredHook } from "../state/memory-db.js";

// ---------------------------------------------------------------------------
// Phase 5 (v13) — Static skeleton-layer collapse
// Phase 5 consolidation — 7 sections -> 5 sections (output shrinks ~25-40%).
//
// Architect now produces 2 prose outline files + one-file-per-character roles/
// folder, plus compat pointer shims. The LLM output contract is 5 blocks:
//
//   === SECTION: story_frame ===   4 prose paragraphs (theme / conflict / world rules+texture / endgame)
//   === SECTION: volume_map ===    5 prose paragraphs + closing "6 rhythm principles (concrete + general)"
//   === SECTION: roles ===         one card per character; protagonist card carries the full arc
//   === SECTION: book_rules ===    ordinary Markdown rules card; host parses structure
//   === SECTION: pending_hooks === 13-column table; may include startChapter=0 seed rows
//
// Consolidation rules (MUST reflect in prompt):
//   - Protagonist arc lives only in roles/<protagonist>.md, never duplicated in story_frame
//   - World iron rules / world texture live only in story_frame's world-tonal-ground, not in book_rules
//   - Rhythm principles live only at the end of volume_map, never as a standalone section
//     (at least 3 concrete principles; the rest may be generic)
//   - Initial state split: character current state -> roles current-state field;
//     initial hooks -> pending_hooks (startChapter=0);
//     environment/era anchors (only for historical / period genres) fold naturally into story_frame
//   - The separate current_state section was removed. Current state is written at runtime into
//     current_state.md (consolidator appends per chapter); the architect emits no structured initial state.
//
// Budget table (4 content items - LLM sections):
//   story_frame <= 3000 chars / volume_map <= 5000 chars / roles total <= 8000 chars
//   book_rules <= 1000 chars (Markdown rules card) / pending_hooks <= 2000 chars
//
// On-disk output contract (unchanged):
//   outline/story_frame.md      <- 4 prose sections
//   outline/volume_map.md       <- 5 prose sections + rhythm-principles closing paragraph
//   roles/major/<name>.md       <- one file per major character
//   roles/minor/<name>.md       <- one file per minor character
//   story_bible.md              <- compat shim
//   character_matrix.md         <- compat shim
//   book_rules.md               <- authoritative Markdown rules card
//   current_state.md            <- seed placeholder file (runtime consolidator appends per chapter)
//   pending_hooks.md            <- architect's initial hook pool
//   emotional_arcs.md           <- runtime state
//
// "Prose density" = the density of the architect LLM's output. All prose rules are baked into the
// architect prompt, never copied from templates.
// ---------------------------------------------------------------------------

export interface ArchitectRole {
  readonly tier: "major" | "minor";
  readonly name: string;
  readonly content: string;
}

export interface ArchitectOutput {
  // Legacy shape — kept for back-compat with consumers that still read the
  // old file names. Filled from the new prose sections below when Phase 5
  // architect runs; external callers see the same surface.
  readonly storyBible: string;
  readonly volumeOutline: string;
  readonly bookRules: string;
  readonly currentState: string;
  readonly pendingHooks: string;
  // Phase 5 new shape. Optional in the type surface so legacy test fixtures
  // that mock only the old fields continue to compile — the architect itself
  // always fills these at runtime.
  readonly storyFrame?: string;
  readonly volumeMap?: string;
  readonly rhythmPrinciples?: string;
  readonly roles?: ReadonlyArray<ArchitectRole>;
}

export class ArchitectIncompleteFoundationError extends Error {
  readonly missing: readonly string[];
  readonly partialContent: string;

  constructor(missing: readonly string[], partialContent: string, message?: string) {
    super(message ?? `Architect foundation incomplete; missing sections: ${missing.join(", ")}`);
    this.name = "ArchitectIncompleteFoundationError";
    this.missing = missing;
    this.partialContent = partialContent;
  }
}

class MissingArchitectSectionsError extends Error {
  readonly missing: readonly string[];
  readonly content: string;

  constructor(missing: readonly string[], content: string) {
    super(`Architect output missing required section${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
    this.name = "MissingArchitectSectionsError";
    this.missing = missing;
    this.content = content;
  }
}

export class ArchitectAgent extends BaseAgent {
  get name(): string {
    return "architect";
  }

  async generateFoundation(
    book: BookConfig,
    externalContext?: string,
    reviewFeedback?: string,
    options?: {
      reviseFrom?: {
        storyBible: string;
        volumeOutline: string;
        bookRules: string;
        characterMatrix: string;
        userFeedback: string;
      };
    },
  ): Promise<ArchitectOutput> {
    const { profile: gp, body: genreBody } =
      await readGenreProfile(this.ctx.projectRoot, book.genre);
    const resolvedLanguage = book.language ?? gp.language;

    const contextBlock = externalContext
      ? `\n\n## External Instruction\nThe following creative instruction comes from an external system; weave it into the foundation:\n\n${externalContext}\n`
      : "";
    const reviewFeedbackBlock = this.buildReviewFeedbackBlock(reviewFeedback, resolvedLanguage);
    const revisePrompt = options?.reviseFrom
      ? this.buildRevisePrompt(options.reviseFrom)
      : "";

    const numericalBlock = gp.numericalSystem
      ? "- A trackable numerical/resource system exists\n- In book_rules, define the core resources, hard caps, and unbreakable rules"
      : "- This genre has no numerical system; no resource ledger is needed";
    const powerBlock = gp.powerScaling ? "- A clear power-scaling ladder exists" : "";
    const eraBlock = gp.eraResearch ? "- Era research support required (weave era anchors into story_frame; state inviolable era limits in book_rules)" : "";

    const systemPrompt = resolvedLanguage === "ko"
      ? this.buildKoreanFoundationPrompt(book, gp, genreBody, contextBlock, reviewFeedbackBlock, numericalBlock, powerBlock, eraBlock)
      : this.buildEnglishFoundationPrompt(book, gp, genreBody, contextBlock, reviewFeedbackBlock, numericalBlock, powerBlock, eraBlock);
    const langPrefix = "";
    const userMessage = resolvedLanguage === "ko"
      ? `"${book.title}" 제목의 ${gp.name} 소설 기초 설정을 생성하세요. 모든 내용은 한국어로 작성하세요.`
      : `Generate the complete foundation for a ${gp.name} novel titled "${book.title}". Write everything in English.`;

    const response = await this.chat([
      { role: "system", content: langPrefix + systemPrompt + revisePrompt },
      { role: "user", content: userMessage },
    ], { temperature: 0.8, maxTokens: 32_000 });

    return this.parseSectionsWithRepair(response.content, resolvedLanguage);
  }

  private buildRevisePrompt(reviseFrom: {
    storyBible: string;
    volumeOutline: string;
    bookRules: string;
    characterMatrix: string;
    userFeedback: string;
  }): string {
    return `\n\n## Existing Foundation Revision Mode
You are upgrading an existing book's foundation from item-style to the current prose-style 5-section structure plus a one-card-per-character roles catalog; if it already has the Phase 5 structure, rewrite it according to user feedback.

Original book content (this is authoritative; its world, characters, mainline, hooks, and tone must be fully preserved):

【story_bible / story_frame full text】
${reviseFrom.storyBible || "(none)"}

【volume_outline / volume_map full text】
${reviseFrom.volumeOutline || "(none)"}

【book_rules full text】
${reviseFrom.bookRules || "(none)"}

【character_matrix / roles full text】
${reviseFrom.characterMatrix || "(none)"}

Your task:
1. Reorganize the existing content into the current 5 SECTION blocks: story_frame / volume_map / roles / book_rules / pending_hooks
2. story_frame uses paragraph-style worldview and core conflict — never fall back to item tables
3. volume_map uses paragraph-style volume/chapter direction, with rhythm principles in the closing paragraph
4. roles must keep one card per character; carry over major/minor judgments from the original content and infer by mainline importance only when missing
5. pending_hooks must preserve all existing unresolved hooks — never clear them just because the foundation is being rewritten
6. Do not alter runtime facts of already-written chapters; do not reset runtime logs other than current_state / pending_hooks

Additional user requirements:
${reviseFrom.userFeedback || "(none)"}
`;
  }

  // -------------------------------------------------------------------------
  // Prose prompt
  // -------------------------------------------------------------------------
  private buildEnglishFoundationPrompt(
    book: BookConfig,
    gp: GenreProfile,
    genreBody: string,
    contextBlock: string,
    reviewFeedbackBlock: string,
    numericalBlock: string,
    powerBlock: string,
    eraBlock: string,
  ): string {
    return `You are the architect of this book. Your only job is to produce **prose-density foundation design** — not tables, not schema, not bullet lists. The book's aura comes from your prose density: Phase 3 planner reads sparse memos out of your volume_map only if it was written to chapter-level prose; the writer only produces living characters because your role sheets carry contrast details; the reviewer only catches hard errors because your story_frame set the tonal anchors.${contextBlock}${reviewFeedbackBlock}

## Book metadata
- Platform: ${book.platform}
- Genre: ${gp.name} (${book.genre})
- Target chapters: ${book.targetChapters}
- Chapter length: ${book.chapterWordCount}
- Title: ${book.title}

## Genre body
${genreBody}

## Output constraints
${numericalBlock}
${powerBlock}
${eraBlock}

## Output contract (5 === SECTION: === blocks)

## Deduplication rule (MANDATORY)
Do not duplicate the same fact across sections. The protagonist's arc lives only in roles; world hard-rules live only in story_frame; rhythm principles live only in the last paragraph of volume_map; character initial status lives only in roles.Current_State; initial hooks live only in pending_hooks (start_chapter=0 rows). **When the book is period fiction / historical fanfic / urban reincarnation** — anything pinned to a real year, season, or historic marker — weave the environment/era anchor into story_frame's world-tonal-ground paragraph (e.g. "July 1985, just after the SARS wave"). **For cultivation / high-fantasy / system genres that have no real-world year, skip it entirely** — do not fabricate an era anchor. If a section repeats content that belongs elsewhere, delete it.

## Output budget (over-budget means cut)
- story_frame ≤ 3000 chars
- volume_map ≤ 5000 chars
- roles ≤ 8000 chars total
- book_rules ≤ 1000 chars (ordinary Markdown rules card)
- pending_hooks ≤ 2000 chars

=== SECTION: story_frame ===

Four prose sections, ~600-900 chars each. No tables. No bullet lists. Real paragraphs. **Do NOT write the protagonist's full arc here** — that is owned by roles/主要角色/<protagonist>.md. Use a single-line pointer inside this block (e.g. "The protagonist is X; full arc lives in roles/主要角色/X.md").

## 01_Theme_and_Tonal_Ground
What is this book actually about — not "hero grows from weak to strong" (empty), but a concrete proposition. Then the tonal ground: warm / cold / fierce / severe — which, and why this and not another. End with a one-line pointer to the protagonist role file.

## 02_Core_Conflict_and_Foreground_Background_Story_Layers
The book's main tension — not "good vs evil" but "because A believes X and B believes Y, they will inevitably collide on Z". At least two opponents: one visible, one structural/systemic. Opponents have their own logic.

**This section must explicitly write out the foreground story / background story layers**:
- **Foreground story**: the surface conflict the reader sees every chapter (cases, combat, leveling up, romance, business moves). Each volume / arc has its own visible goal and closure point.
- **Background story**: the hidden machine running through the whole book — the puppet master, conspiracy, origin secret, systemic oppression, fated curse. The reader assembles it from fragments; full payoff lands near the finale.

The two layers must be causally linked, not parallel universes — every foreground conflict should trace back to some gear of the background machine turning. **Foreground-only story collapses into a set of disconnected episodes with no forward pull; background-only story is suffocating and never delivers. Write both in prose here, and name how they interlock.**

## 03_World_Tonal_Ground (hard rules + sensory tone + book-specific rules)
The world's operating rules. 3-5 unbreakable laws written as prose, not bullets. Sensory texture: wet or dry, fast or slow, noisy or quiet — give the writer an anchor. **This paragraph also absorbs the narrative prose that used to live in book_rules (narrative perspective, core conflict driver, book-specific rules).** Write them all here once. Do not repeat them in book_rules.

## 04_Endgame_Direction_and_Book_Objective
What the last chapter roughly feels like. The final shot: where, doing what, around whom, thinking what. A distant target for every planner call downstream.

**End this paragraph with a one-sentence Book Objective** (the root of the recursive OKR outline): when this book is done, the protagonist must reach a **verifiable end-state** (e.g., "rise from errand disciple to sect elder and publicly vindicate the parental case", "go from undocumented migrant worker to running three fur-trade companies and personally putting the ex-husband in prison"). Do NOT use vague words like "grow stronger" or "take revenge" — write a concrete state an outside observer can check "achieved / not achieved". This Book Objective is the root of the full-book OKR outline; volume_map will decompose it per volume below.

=== SECTION: volume_map ===

Prose volume map, **5 sections + 1 closing rhythm paragraph**. **Critical requirement: stay at volume-level prose only** — specify each volume's theme, emotional curve, cross-volume hooks, character stage goals, and volume-end irreversible changes. **Do NOT prescribe chapter-level tasks** (no "chapter 17 sends him home"). Chapter planning is the Phase 3 planner's job; the architect builds the skeleton, not the chapter list.

## 01_Volume_Themes_and_Emotional_Curves
How many volumes? Each volume's theme in one sentence; each volume's emotional curve as a paragraph (where pressured, where rewarding, where cold, where warm). Not mechanical rotation.

## 02_Cross_Volume_Hooks_and_Payoff_Promises (cover BOTH foreground and background layers)
Volume 1 plants hook A, paid off in volume N; volume 2 plants hook B, paid off in volume M. Prose, not tables. **Stay at volume-level** (e.g., "the origin mystery planted in volume 1 pays off in volume 3"); do not specify chapter numbers.

**Hooks must cover BOTH foreground and background layers** (matching the two-layer story established in story_frame.02):
- Foreground hooks: short-range arc-level hooks (case mystery, opponent identity, resource grab), paid off within 1-2 volumes
- Background hooks: full-book main-line hooks (ultimate truth, origin, systemic secret), paid off near the finale. The 3-7 load-bearing ones are core_hook=true

**If this paragraph only carries foreground hooks with no background seeds, you have lost the book's forward pull axis. Add them.**

## 03_Per_Volume_OKRs (Objective + 3 Key Results)
Recursive OKR outline that decomposes the Book Objective (root O set at the end of story_frame.04): every volume must explicitly state:
- **Objective (volume-level goal)**: a **verifiable state** the protagonist must reach by volume end, one sentence, logically chained to the Book Objective (e.g., if Book O = "become sect elder and vindicate the parental case", then Vol 1 O = "move from errand disciple into the registered disciple roster and recover the first lead pointing to the truth")
- **Key Results (3 items, quantifiable / observable)**: three concrete sub-achievements whose completion can be checked by an outside observer (e.g., KR1 = "take over the pharmacy garden steward seat", KR2 = "lock in a stable alliance with Lingan Peak", KR3 = "uncover the first half-page fragment of the parental case file"). No vague KRs like "gets stronger" / "matures".

Supporting characters' stage changes (master dies end of vol 2, opponent breaks bad in vol 3) go as notes under the relevant KR. Stage only — full arc lives in roles. **The 3 KRs per volume are the direct input for the planner: once it sees 3 KRs for a volume, it paces chapter tasks at roughly one KR advanced every 3-5 chapters.**

## 04_Volume_End_Mandatory_Changes
Each volume's last chapter must contain an irreversible event. Prose, one paragraph per volume. **Write what must happen, not which chapter**.

## 05_Rhythm_Principles (concrete + universal)
**This is the single home for rhythm principles — no separate rhythm_principles section exists.** Output 6 rhythm principles. **At least 3 must be concretized for this book** (e.g., "every 5 chapters in the first 30, hit one small payoff"); the rest may stay as universal rules (e.g., "no deus ex machina", "plant the foreshadow 3-5 chapters before the climax"). A mix of concrete + universal is valid. Bad: "rhythm must balance tension and release". Good: "every 5 chapters in the first 30 carries a small payoff landing in the last 300 chars of the chapter". Cover (order flexible, substitutions of equal weight are allowed): (1) climax spacing, (2) breath frequency, (3) hook density, (4) information release pacing, (5) payoff rhythm, (6) relationship advancement — each 2-3 sentences.

If the external instructions specify content proportions (for example politics/romance 50/50 or career/relationship weighting), this paragraph must turn that into a full-book rhythm promise: which volumes lean toward which line, which line must be visible in every 3-5 chapter mini-cycle, and which line carries fallout after climaxes. Do not merely say "keep it balanced."

=== SECTION: roles ===

One-file-per-character prose. **The protagonist card is the single source of truth for the protagonist's arc** — story_frame no longer carries it, and writer/planner both read it here.

---ROLE---
tier: major
name: <character name>
---CONTENT---
## Core_Tags
(3-5 tags + one sentence on why those tags)

## Contrast_Detail
(1-2 concrete details that contradict the core tags — "ice-cold killer but leaves fish bones for stray cats". Contrast detail is the formula for character dimensionality.)

## Back_Story
(Prose paragraph — how this person became who they are. Key past only, keep it lean.)

## Protagonist_Arc (start → end → cost)
**Mandatory for the protagonist; optional for other majors with substantial arcs.** Where they start (identity, situation, core flaw, initial desire); where they land (who they become, what they gain or lose); the irreversible cost they pay for that landing. Show internal displacement, not just growth. This section absorbs what used to live in story_frame.02_Protagonist_Arc.

## Current_State (initial state at chapter 0)
(Where they are at chapter 0, what's on their mind, most recent worry. **Character-only**: initial hooks go in pending_hooks start_chapter=0 rows; environment / era anchors (when the genre has a real year) are woven into story_frame's world-tonal-ground paragraph. No separate current_state section is produced.)

## Relationship_Network
(With protagonist, with other major characters. One line each. Relationships are dynamic, not labels.)

## Inner_Driver
(What they want, why, what they're willing to pay.)

## Growth_Arc
(Internal displacement across the book. Can be short for non-protagonists.)

---ROLE---
tier: major
name: <next major>
---CONTENT---
...

(Aim for 2-3 majors + 2-3 supporting majors. Quality over quantity — do not pad.)

---ROLE---
tier: minor
name: <minor name>
---CONTENT---
(Simplified: only 4 sections — Core_Tags / Contrast_Detail / Current_State / Relationship_to_Protagonist, 1-2 lines each.)

(3-5 minors.)

=== SECTION: book_rules ===

Output ordinary Markdown. Do NOT output YAML frontmatter, JSON, or code fences. This is a compact rules card readable by both runtime and writers; long narrative guidance already lives in story_frame.03_World_Tonal_Ground.

## Protagonist
- Name: <protagonist name>
- Personality lock: <3-5 personality keywords, comma-separated>
- Behavioral constraints: <3-5 behavioral boundaries>

## Genre Lock
- Primary: ${book.genre}
- Forbidden: <2-3 forbidden style/system intrusions>

## Narrative Person
<Write first person or third person ONLY if the user explicitly requested it; otherwise write "none".>

${gp.numericalSystem ? `## Numerical / Resource Rules
- Core resources: <core resource types>
- Hard cap: <setting-specific cap that cannot be broken by plot convenience>` : ""}

${gp.eraResearch ? `## Era Constraints
- <2-3 constraints tied to policy, prices, technology, or social environment>` : ""}

## Prohibitions
- <3-5 book-specific prohibitions>

=== SECTION: pending_hooks ===

Initial hook pool (Markdown table), Phase 7 extended columns:
| hook_id | start_chapter | type | status | last_advanced_chapter | expected_payoff | payoff_timing | depends_on | pays_off_in_arc | core_hook | half_life | notes |

Rules:
- Column 5 is a pure chapter number, not narrative description
- At book creation all planned hooks have last_advanced_chapter = 0
- Ordinary seed rows must not use status "open"; use "deferred" until prose actually advances them. Only load-bearing core / dependency / cross-volume hooks may be pre-promoted by the runtime into active hook debt
- Column 7 must be: immediate / near-term / mid-arc / slow-burn / endgame
- Column 8 (depends_on): upstream hook ids that must be planted / paid off before this one fires, formatted [H003, H007]; write "none" if no upstream
- Column 9 (pays_off_in_arc): free-form prose on where this hook is scheduled to pay off (e.g. "mid of volume 2", "right before the finale"). NOT parsed into chapter numbers
- Column 10 (core_hook): true / false. Core hooks are main-line load-bearing (central mystery, identity, key promise). A book typically has 3-7 cores; everything else is false
- Column 11 (half_life): optional integer chapters. If blank, derived from payoff_timing (immediate/near-term = 10, mid-arc = 30, slow-burn/endgame = 80)
- Put initial signal text in notes, not column 5
- **Initial world / alliance state**: any load-bearing initial condition ("protagonist carries the father's notebook", "the regime already watches the harbor") can be seeded as a start_chapter=0 row with a note-column tag indicating its initial-state nature.

## Final emphasis
- Fit ${book.platform} platform taste and ${gp.name} genre traits
- Protagonist persona clear with sharp behavioral boundaries
- Hooks planted with payoff promises; supporting characters have independent motivation
- **story_frame / volume_map / roles must be prose density — no bullet-list degradation**
- **book_rules is an ordinary Markdown rules card — no YAML, JSON, code fence, or long prose**
- **Do NOT emit rhythm_principles or current_state as separate sections** — rhythm principles live in the last paragraph of volume_map; character initial status goes in roles.Current_State; initial hooks go in pending_hooks (start_chapter=0 rows); environment / era anchors (only when the genre has a real year) are woven into story_frame's world-tonal-ground paragraph
- **pending_hooks table MUST carry Phase 7 extended columns — depends_on spells out the causal chain, pays_off_in_arc locks the approximate payoff location, core_hook marks main-line load-bearing hooks (3-7 per book), half_life only on priority hooks**

## Hard completeness check (read before generating)
You MUST emit all **5 SECTION blocks in order**: story_frame → volume_map → roles → book_rules → pending_hooks. Do NOT stop after story_frame or volume_map just because they ran long. Even if roles lists only 3 characters, book_rules is a small Markdown block, and pending_hooks has only 3 rows, all five must appear. The output is only considered delivered after the last row of pending_hooks is written.`;
  }

  // -------------------------------------------------------------------------
  // Prose prompt — Korean (owner-facing foundation files must be born in 한글)
  // -------------------------------------------------------------------------
  private buildKoreanFoundationPrompt(
    book: BookConfig,
    gp: GenreProfile,
    genreBody: string,
    contextBlock: string,
    reviewFeedbackBlock: string,
    numericalBlock: string,
    powerBlock: string,
    eraBlock: string,
  ): string {
    return `당신은 이 책의 건축가입니다. 당신의 유일한 임무는 **산문 밀도의 기초 설계**를 만드는 것입니다 — 표도 아니고, 스키마도 아니고, 글머리 기호 목록도 아닙니다. 책의 영혼은 당신의 산문 밀도에서 나옵니다. Phase 3 플래너는 volume_map이 챕터 수준 산문으로 쓰였을 때만 제대로 된 메모를 읽어내고, writer는 역할 카드에 대비 디테일이 살아있을 때만 살아있는 캐릭터를 만들어내며, 감수자는 story_frame에 분위기 앵커가 설정되어 있을 때만 진짜 오류를 잡아냅니다.${contextBlock}${reviewFeedbackBlock}

## 책 메타데이터
- 플랫폼: ${book.platform}
- 장르: ${gp.name} (${book.genre})
- 목표 화수: ${book.targetChapters}
- 회차 분량: ${book.chapterWordCount}자
- 제목: ${book.title}

## 장르 본문
${genreBody}

## 출력 제약
${numericalBlock}
${powerBlock}
${eraBlock}

## 출력 계약 (5개 === SECTION: === 블록)

## 중복 금지 규칙 (필수 준수)
같은 사실을 여러 섹션에 중복 서술하지 마세요. 주인공 아크는 roles에만, 세계관 철칙은 story_frame에만, 리듬 원칙은 volume_map 마지막 단락에만, 캐릭터 초기 상태는 roles.Current_State에만, 초기 복선은 pending_hooks(start_chapter=0 행)에만 배치하세요. **역사물 / 실제 연도가 고정된 장르**라면 환경·시대 앵커를 story_frame의 세계관 톤 단락에 자연스럽게 엮으세요. **판타지 / 무협 / 시스템물 등 현실 연도가 없는 장르**라면 시대 앵커를 만들지 말고 생략하세요. 한 섹션이 다른 섹션의 내용을 반복하면 삭제하세요.

## 분량 예산 (초과 시 절삭)
- story_frame ≤ 3000자
- volume_map ≤ 5000자
- roles 합계 ≤ 8000자
- book_rules ≤ 1000자 (일반 Markdown 규칙 카드)
- pending_hooks ≤ 2000자

=== SECTION: story_frame ===

산문 단락 4개, 각 ~600-900자. 표 없음. 글머리 기호 없음. 진짜 문단으로 쓰세요. **주인공의 전체 아크를 여기에 쓰지 마세요** — 그것은 roles/<주인공명>.md의 소관입니다. 이 블록 안에 한 줄 포인터만 배치하세요 (예: "주인공은 X; 전체 아크는 roles/X.md 참조").

## 01_주제와_분위기_바탕
이 책이 실제로 무엇에 관한 것인가 — "약자가 성장한다"(공허함)가 아니라 구체적 명제. 그리고 분위기 바탕: 따뜻함 / 차가움 / 맹렬함 / 혹독함 — 무엇인지, 왜 그것인지. 주인공 역할 파일을 가리키는 한 줄 포인터로 끝내세요.

## 02_핵심_갈등과_표층_심층_서사
이 책의 핵심 긴장 — "선과 악"이 아니라 "A는 X를 믿고 B는 Y를 믿기 때문에 Z에서 반드시 충돌한다". 최소 두 명의 대항자: 하나는 가시적, 하나는 구조적/체제적. 대항자들에게도 자기 논리가 있다.

**표층 서사와 심층 서사를 명시적으로 구분하여 쓰세요**:
- **표층 서사**: 매 화 독자가 보는 표면적 갈등 (사건, 전투, 성장, 연애, 사업). 각 권/아크마다 고유한 목표와 마무리 지점이 있다.
- **심층 서사**: 책 전체를 관통하는 숨겨진 장치 — 흑막, 음모, 기원의 비밀, 체제적 탄압, 운명적 저주. 독자는 조각들을 모아서 완성하고, 진짜 보상은 종반에 터진다.

두 층위는 인과적으로 연결되어야 한다 — 모든 표면 갈등은 심층 장치의 톱니바퀴에서 비롯된다. **표층만 있으면 연결 안 된 에피소드 나열이 되고, 심층만 있으면 숨 막히는 이야기가 된다. 둘 다 산문으로 쓰고 어떻게 맞물리는지 명명하라.**

## 03_세계관_톤과_바탕 (철칙 + 감각 + 책 특유 규칙)
세계 운영 규칙. 글머리 기호가 아닌 산문으로 쓴 3~5개의 깨질 수 없는 법칙. 감각적 질감: 축축/건조, 빠름/느림, 시끄러움/고요함 — writer에게 앵커를 줘라. **이 단락은 원래 book_rules에 있던 서술적 내용(서술 시점, 갈등 동인, 책 특유 규칙)도 흡수한다.** 여기에 한 번만 쓰고 book_rules에 반복하지 마세요.

## 04_종반_방향과_책_목표
마지막 화가 대략 어떤 느낌인지. 마지막 장면: 어디서, 누가, 무엇을 하며, 무엇을 생각하는가. 다운스트림 모든 planner 호출의 먼 표적.

**이 단락을 한 문장의 책 목표(Book Objective)로 끝내세요** (재귀 OKR 아웃라인의 루트): 책이 끝났을 때 주인공이 도달해야 하는 **검증 가능한 종결 상태**(예: "잡일 도제에서 장로로 승격하고 부모의 누명을 공개적으로 벗는다"). "성장한다", "복수한다" 같은 막연한 표현 금지 — 외부 관찰자가 "달성/미달성"을 판정할 수 있는 구체적 상태를 쓰세요.

=== SECTION: volume_map ===

권별 산문 지도, **5개 섹션 + 1개 클로징 리듬 단락**. **필수 요건: 권 수준 산문만** — 각 권의 주제, 감정 곡선, 크로스권 복선, 캐릭터 단계별 목표, 광 끝의 돌이킬 수 없는 변화를 명시하세요. **챕터별 과제를 지시하지 마세요** ("17장에서 집에 간다" 등). 챕터 계획은 Phase 3 플래너의 몫입니다.

## 01_권별_주제와_감정_곡선
몇 권인가? 각 권의 주제를 한 문장으로; 각 권의 감정 곡선을 단락으로 (압박 구간, 보상 구간, 한랭 구간, 온난 구간). 기계적 로테이션 금지.

## 02_크로스권_복선과_회수_약속 (표층+심층 모두 커버)
1권에서 복선 A를 심고 N권에서 회수; 2권에서 복선 B를 심고 M권에서 회수. 산문으로, 표 아님. **권 수준 유지** (예: "1권에서 심은 기원의 미스터리는 3권에서 회수"); 챕터 번호 지정 금지.

**복선은 표층과 심층 레이어를 모두 커버해야 합니다** (story_frame.02의 2층 서사와 일치):
- 표층 복선: 아크급 훅 (사건 미스터리, 상대 정체, 자원 탈취), 1-2권 내 회수
- 심층 복선: 책 전체 메인라인 훅 (궁극 진실, 기원, 체제 비밀), 종반부 회수. 이 중 3-7개가 core_hook=true

**이 단락이 배경 복선 없이 표층 복선만 담고 있다면, 책의 전진 추축을 잃은 것입니다. 추가하세요.**

## 03_권별_OKR (목표 + 핵심 결과 3개)
책 목표(루트 O)를 분해하는 재귀 OKR 아웃라인: 매 권마다 명시해야 할 항목:
- **목표(권 수준)**: 주인공이 권 끝까지 도달해야 하는 **검증 가능한 상태**, 한 문장, 책 목표와 논리적으로 연쇄됨 (예: Book O = "장로 승격 + 부모의 누명 벗기"라면 Vol 1 O = "잡일 도제에서 입적 제자 명단에 올라 첫 진실의 단서 확보")
- **핵심 결과(3개, 정량화/관찰 가능)**: 외부 관찰자가 달성 여부를 확인할 수 있는 세 가지 구체적 하위 성취 (예: KR1 = "약원 관리인 자리 탈환", KR2 = "영안봉과 안정적 동맹 체결", KR3 = "부모 사건 서류의 전반부 조각 발굴"). "강해진다"/"성숙해진다" 같은 막연한 KR 금지.

조연 캐릭터의 단계 변화(스승이 2권 끝에 사망, 적이 3권에서 흑화)는 해당 KR 아래 노트로 배치. 단계만 — 전체 아크는 roles에. **권당 3개의 KR이 플래너의 직접 입력입니다: 플래너가 권별 3개 KR을 보면 챕터 과제를 대략 3-5장에 하나씩 KR을 진전시키는 페이스로 배치합니다.**

## 04_권말_필수_변화
각 권의 마지막 화에는 돌이킬 수 없는 사건이 포함되어야 합니다. 권당 한 단락의 산문. **무엇이 일어나야 하는지 쓰세요, 몇 화인지가 아니라.**

## 05_리듬_원칙 (구체 + 보편)
**리듬 원칙의 유일한 보금자리입니다 — 별도 rhythm_principles 섹션은 존재하지 않습니다.** 리듬 원칙 6개를 출력하세요. **최소 3개는 이 책에 구체화** (예: "첫 30화에서 5화마다 작은 보상 하나"), 나머지는 보편 규칙 가능 (예: "기계신(Deus ex Machina) 금지", "클라이맥스 3-5화 전에 복선 심기"). 구체+보편 혼합 유효. 나쁨: "긴장과 이완의 균형". 좋음: "첫 30화에서 5화마다 마지막 300자 안에 작은 보상이 떨어진다". 커버 (순서 유동, 동등한 대체 허용): (1) 클라이맥스 간격, (2) 호흡 빈도, (3) 복선 밀도, (4) 정보 공개 속도, (5) 보상 리듬, (6) 관계 진전 — 각 2-3문장.

외부 지시가 콘텐츠 비율을 명시하는 경우 (예: 정치/연애 50:50, 커리어/관계 가중치), 이 단락은 전체 책의 리듬 약속으로 전환해야 합니다: 어떤 권이 어느 선으로 기울고, 어느 선이 3-5화 미니사이클마다 보여야 하는지, 어느 선이 클라이맥스 후 낙폭을 담당하는지. "균형을 유지하라"라고만 쓰지 마세요.

=== SECTION: roles ===

캐릭터당 하나의 산문 파일. **주인공 카드가 주인공 아크의 단일 진실 공급원입니다** — story_frame은 더 이상 이것을 담지 않으며, writer/planner가 모두 여기서 읽습니다.

---ROLE---
tier: major
name: <캐릭터 이름>
---CONTENT---
## Core_Tags
(3-5개 태그 + 그 태그인 이유를 한 문장으로)

## Contrast_Detail
(핵심 태그에 모순되는 1-2개 구체적 디테일 — "얼음 같은 킬러지만 길고양이에게 생선가시를 남겨준다". 대비 디테일이 캐릭터 입체성의 공식입니다.)

## Back_Story
(산문 단락 — 이 사람이 어떻게 지금의 자신이 되었는가. 핵심 과거만, 간결하게.)

## Protagonist_Arc (시작 → 도착 → 대가)
**주인공 필수; 실질적 아크가 있는 다른 major는 선택.** 시작점(정체, 처지, 핵심 결함, 초기 욕망); 도착점(누가 되는가, 무엇을 얻거나 잃는가); 그 도착을 위해 지불하는 돌이킬 수 없는 대가. 단순 성장이 아닌 내적 변위를 보여주세요. 이 섹션은 원래 story_frame.02_Protagonist_Arc에 있던 것을 흡수합니다.

## Current_State (0화 시점 초기 상태)
(0화 시점 위치, 생각, 최근 걱정. **캐릭터 전용**: 초기 복선은 pending_hooks start_chapter=0 행으로; 시대/환경 앵커는 story_frame의 세계관 톤 단락에 엮임. 별도 current_state 섹션은 생성하지 않음.)

## Relationship_Network
(주인공과, 다른 주요 캐릭터와. 각 한 줄. 관계는 라벨이 아니라 동적입니다.)

## Inner_Driver
(무엇을 원하는가, 왜, 무엇을 지불할 의향이 있는가.)

## Growth_Arc
(책 전체에 걸친 내적 변위. 주인공 외에는 짧아도 됩니다.)

---ROLE---
tier: major
name: <다음 주요 캐릭터>
---CONTENT---
...

(major 2-3명 + 조연급 major 2-3명 목표. 양보다 질 — 패딩 금지.)

---ROLE---
tier: minor
name: <단역 캐릭터>
---CONTENT---
(간소화: Core_Tags / Contrast_Detail / Current_State / Relationship_to_Protagonist 4개 섹션만, 각 1-2줄.)

(단역 3-5명.)

=== SECTION: book_rules ===

일반 Markdown 출력. YAML frontmatter, JSON, 코드 펜스 금지. 런타임과 writer 모두 읽을 수 있는 컴팩트한 규칙 카드입니다. 긴 서술 가이던스는 이미 story_frame.03_World_Tonal_Ground에 있습니다.

## 주인공
- 이름: <주인공 이름>
- 성격 고정: <3-5개 성격 키워드, 쉼표 구분>
- 행동 제약: <3-5개 행동 경계>

## 장르 잠금
- 주 장르: ${book.genre}
- 금지: <2-3개 금지된 스타일/체제 침입>

## 서술 시점
<사용자가 명시적으로 요청한 경우에만 1인칭 또는 3인칭 작성; 아니면 "none".>

${gp.numericalSystem ? `## 수치/자원 규칙
- 핵심 자원: <핵심 자원 유형>
- 상한: <설정 특유의, 플롯 편의로 깨질 수 없는 상한>` : ""}

${gp.eraResearch ? `## 시대 제약
- <정책, 물가, 기술, 사회 환경에 연결된 2-3개 제약>` : ""}

## 금지사항
- <책 특유의 금지사항 3-5개>

=== SECTION: pending_hooks ===

초기 복선 풀(Markdown 표), Phase 7 확장 컬럼:
| hook_id | start_chapter | type | status | last_advanced_chapter | expected_payoff | payoff_timing | depends_on | pays_off_in_arc | core_hook | half_life | notes |

규칙:
- 5열은 순수 챕터 번호이며 서술형 묘사가 아님
- 책 생성 시점의 모든 계획 복선은 last_advanced_chapter = 0
- 일반 시드 행은 status "open" 사용 금지; 산문이 실제로 진전시킬 때까지 "deferred" 사용. 핵심/의존성/크로스권 복선만 런타임이 활성 복선 채무로 사전 승격 가능
- 7열은 반드시: immediate / near-term / mid-arc / slow-burn / endgame
- 8열(depends_on): 이것이 발동하기 전에 심기/회수되어야 하는 상류 hook_id, [H003, H007] 형식; 상류 없으면 "none"
- 9열(pays_off_in_arc): 이 복선이 회수될 예정 위치의 자유 산문 (예: "2권 중반", "종반 직전"). 챕터 번호로 파싱되지 않음
- 10열(core_hook): true / false. 코어 복선은 메인라인 내하중(중심 미스터리, 정체, 핵심 약속). 한 책에 보통 3-7개; 나머지는 false
- 11열(half_life): 선택적 정수 화수. 공란이면 payoff_timing에서 파생 (immediate/near-term = 10, mid-arc = 30, slow-burn/endgame = 80)
- 초기 신호 텍스트는 notes에 배치, 5열이 아님
- **초기 세계/동맹 상태**: ("주인공이 아버지의 노트북을 지니고 있다", "체제가 이미 항구를 감시하고 있다") 같은 내하중 초기 조건은 start_chapter=0 행으로 시드 가능하며, note 열에 초기 상태임을 나타내는 태그 기입

## 최종 강조
- ${book.platform} 플랫폼 취향과 ${gp.name} 장르 특성 반영
- 주인공 페르소나가 명확하고 행동 경계가 뚜렷함
- 복선에 회수 약속 심기; 조연 캐릭터에게 독립적 동기 부여
- **story_frame / volume_map / roles는 산문 밀도 유지 — 글머리 기호 저하 금지**
- **book_rules는 일반 Markdown 규칙 카드 — YAML, JSON, 코드펜스, 장문 산문 금지**
- **rhythm_principles 또는 current_state를 별도 섹션으로 출력 금지** — 리듬 원칙은 volume_map 마지막 단락에; 캐릭터 초기 상태는 roles.Current_State에; 초기 복선은 pending_hooks(start_chapter=0 행)에; 시대/환경 앵커(실제 연도가 있는 장르만)는 story_frame의 세계관 톤 단락에 엮임
- **pending_hooks 표는 반드시 Phase 7 확장 컬럼 포함 — depends_on은 인과 사슬을 명시하고, pays_off_in_arc는 회수 예정 위치를 잠그며, core_hook는 메인라인 내하중 복선을 표시하고(책당 3-7개), half_life는 우선순위 복선에만**

## 완전성 검사 (생성 전 필독)
**5개 SECTION 블록을 반드시 순서대로** 출력하세요: story_frame → volume_map → roles → book_rules → pending_hooks. story_frame이나 volume_map이 길어졌다는 이유로 중간에 멈추지 마세요. roles에 캐릭터가 3명만 있어도, book_rules가 짧은 Markdown 블록이어도, pending_hooks에 행이 3개만 있어도, 5개 모두 나타나야 합니다. pending_hooks의 마지막 행이 작성되어야만 출력이 전달된 것으로 간주됩니다.`;
  }


  // -------------------------------------------------------------------------
  // Parsing
  // -------------------------------------------------------------------------
  private async parseSectionsWithRepair(content: string, language: "ko" | "en"): Promise<ArchitectOutput> {
    try {
      return this.parseSections(content, language);
    } catch (error) {
      if (!(error instanceof MissingArchitectSectionsError)) {
        throw error;
      }

      const repaired = await this.repairMissingSections(error, language);
      try {
        return this.parseSections(repaired, language);
      } catch (repairError) {
        if (repairError instanceof MissingArchitectSectionsError) {
          const missing = repairError.missing.join("、");
          const message = `The story foundation came back incomplete (missing: ${repairError.missing.join(", ")}). `
              + "This usually means the model didn't write every section in one pass — it's not a problem with your input. "
              + "Try again, or switch to a stronger model (e.g. deepseek-v4-pro / gpt-5.5) and regenerate.";
          throw new ArchitectIncompleteFoundationError(
            repairError.missing,
            repairError.content,
            message,
          );
        }
        throw repairError;
      }
    }
  }

  private async repairMissingSections(
    error: MissingArchitectSectionsError,
    language: "ko" | "en",
  ): Promise<string> {
    const missingList = error.missing.join(", ");
    const system = [
          "You repair InkOS architect output formatting.",
          "The previous draft is partially useful but is missing required SECTION blocks.",
          "Do not invent a new book. Preserve usable existing content and add the missing parts.",
          "Return the complete output with exactly these 5 SECTION blocks in order: story_frame, volume_map, roles, book_rules, pending_hooks.",
          "book_rules must be ordinary Markdown, not YAML. pending_hooks must be a Markdown table.",
          "Do not explain the repair.",
        ].join("\n");
    const user = `Missing sections: ${missingList}\n\nOriginal partial output:\n\n${error.content}`;

    const response = await this.chat([
      { role: "system", content: system },
      { role: "user", content: user },
    ], { temperature: 0.2 });
    return response.content;
  }

  private parseSections(content: string, language: "ko" | "en"): ArchitectOutput {
    const parsedSections = this.parseArchitectSectionMap(content);

    // Phase 5 new sections take precedence.
    const storyFrame = parsedSections.get("story_frame") ?? "";
    const volumeMap = parsedSections.get("volume_map") ?? "";
    const rhythmPrinciples = parsedSections.get("rhythm_principles") ?? "";
    const rolesRaw = parsedSections.get("roles") ?? "";

    // Legacy sections (still produced for back-compat where needed).
    // If the model used old section names we still accept them.
    const legacyStoryBible = parsedSections.get("story_bible") ?? "";
    const legacyVolumeOutline = parsedSections.get("volume_outline") ?? "";
    const bookRules = parsedSections.get("book_rules");
    // Phase 5 consolidation: current_state is no longer a required section.
    // Legacy books (v12 / Phase 5 initial / pre-revert) and import/fanfic
    // regenerations may still produce it — accept the value when present,
    // fall through to empty seed when absent (consolidator will populate at
    // runtime). Era/setting anchors that used to motivate a separate
    // current_state block now live naturally inside story_frame.世界观底色
    // for genres that have a real-world year anchor; other genres (修仙/玄幻/
    // 系统文) omit them entirely.
    const currentStateLegacy = parsedSections.get("current_state") ?? "";
    const pendingHooksRaw = parsedSections.get("pending_hooks");

    // 5-section required contract: story_frame (or legacy story_bible),
    // volume_map (or legacy volume_outline), roles, book_rules, pending_hooks.
    //
    // Backward compat: v12 outputs used story_bible/volume_outline and
    // embedded character data inside story_bible — they had no roles block.
    // When the model uses ONLY legacy section names, we accept an empty roles
    // list (consolidator/readers fall back to the character_matrix shim).
    // When the new story_frame / volume_map names are used we require roles.
    const usingLegacyOutlineNames = !storyFrame && !volumeMap
      && (legacyStoryBible.length > 0 || legacyVolumeOutline.length > 0);

    const missing: string[] = [];
    const effectiveStoryFrame = storyFrame || legacyStoryBible;
    const effectiveVolumeMap = volumeMap || legacyVolumeOutline;
    if (!effectiveStoryFrame) missing.push("story_frame");
    if (!effectiveVolumeMap) missing.push("volume_map");
    if (!rolesRaw.trim() && !usingLegacyOutlineNames) missing.push("roles");
    if (!bookRules) missing.push("book_rules");
    if (!pendingHooksRaw) missing.push("pending_hooks");
    if (missing.length > 0) {
      throw new MissingArchitectSectionsError(missing, content);
    }

    const roles = this.parseRoles(rolesRaw);
    const pendingHooks = this.normalizePendingHooksSection(
      this.stripTrailingAssistantCoda(pendingHooksRaw!),
      effectiveVolumeMap,
    );

    // Synthesize legacy-facing content from new prose (so back-compat callers
    // still receive real content instead of empty strings).
    const storyBible = legacyStoryBible || this.buildStoryBibleShim(language);
    const volumeOutline = legacyVolumeOutline || effectiveVolumeMap;

    return {
      storyBible,
      volumeOutline,
      bookRules: bookRules!,
      // currentState: empty string when architect no longer emits the section;
      // writeFoundationFiles seeds current_state.md with a placeholder so
      // consolidator / state-bootstrap readers find a valid file on first boot.
      currentState: currentStateLegacy,
      pendingHooks,
      storyFrame: effectiveStoryFrame,
      volumeMap: effectiveVolumeMap,
      rhythmPrinciples,
      roles,
    };
  }

  private parseArchitectSectionMap(content: string): Map<string, string> {
    const sectionPattern = /^\s{0,3}(?:#{1,6}\s*)?===\s*SECTION\s*[：:]\s*([^\n=]+?)\s*===\s*(?:#+\s*)?$/gim;
    const markerMatches = [...content.matchAll(sectionPattern)].map((match) => ({
      name: this.normalizeSectionName(match[1] ?? ""),
      index: match.index ?? 0,
      markerLength: match[0].length,
    }));
    if (markerMatches.length > 0) {
      return this.sliceArchitectSections(content, markerMatches);
    }

    const headingPattern = /^\s{0,3}#{1,3}\s+(.+?)\s*$/gim;
    const headingMatches = [...content.matchAll(headingPattern)]
      .map((match) => ({
        name: this.canonicalSectionNameFromHeading(match[1] ?? ""),
        index: match.index ?? 0,
        markerLength: match[0].length,
      }))
      .filter((match): match is { readonly name: string; readonly index: number; readonly markerLength: number } =>
        Boolean(match.name),
      );
    return this.sliceArchitectSections(content, headingMatches);
  }

  private sliceArchitectSections(
    content: string,
    matches: ReadonlyArray<{ readonly name: string; readonly index: number; readonly markerLength: number }>,
  ): Map<string, string> {
    const parsedSections = new Map<string, string>();
    for (let i = 0; i < matches.length; i++) {
      const match = matches[i]!;
      const start = match.index + match.markerLength;
      const end = matches[i + 1]?.index ?? content.length;
      parsedSections.set(match.name, content.slice(start, end).trim());
    }
    return parsedSections;
  }

  /**
   * Parse ---ROLE---...---CONTENT---... blocks from the roles section.
   * Drops malformed entries silently — this is prose the LLM produced,
   * not machine input.
   */
  private parseRoles(raw: string): ReadonlyArray<ArchitectRole> {
    if (!raw.trim()) return [];

    const blocks = raw.split(/^---ROLE---$/m).map((chunk) => chunk.trim()).filter(Boolean);
    const roles: ArchitectRole[] = [];

    for (const block of blocks) {
      const contentSplit = block.split(/^---CONTENT---$/m);
      if (contentSplit.length < 2) continue;

      const headerRaw = contentSplit[0]!.trim();
      const content = contentSplit.slice(1).join("\n---CONTENT---\n").trim();

      const tierMatch = headerRaw.match(/tier\s*[:：]\s*(major|minor|主要|次要)/i);
      const nameMatch = headerRaw.match(/name\s*[:：]\s*(.+)/i);
      if (!tierMatch || !nameMatch) continue;

      const tierValue = tierMatch[1]!.toLowerCase();
      const tier: "major" | "minor" = (tierValue === "major" || tierValue === "主要") ? "major" : "minor";
      const name = nameMatch[1]!.trim();
      if (!name || !content) continue;

      roles.push({ tier, name, content });
    }

    return roles;
  }

  private buildStoryBibleShim(language: "ko" | "en"): string {
    return `# Story Bible (compat pointer — deprecated)\n\n> This file is kept for external readers only. The authoritative source is now:\n> - outline/story_frame.md (theme / tonal ground / core conflict / world rules / endgame)\n> - outline/volume_map.md (chapter-granular plot map)\n> - roles/ directory (one-file-per-character sheets)\n`;
  }

  private buildCharacterMatrixShim(roles: ReadonlyArray<ArchitectRole>, language: "ko" | "en"): string {
    const majorLines = roles.filter((role) => role.tier === "major")
      .map((role) => `- roles/主要角色/${role.name}.md`);
    const minorLines = roles.filter((role) => role.tier === "minor")
      .map((role) => `- roles/次要角色/${role.name}.md`);

    return `# Character Matrix (compat pointer — deprecated)\n\n> This file is kept for external readers only. Authoritative source is now the roles/ directory (one-file-per-character).\n\n## Major characters\n\n${majorLines.join("\n") || "(none)"}\n\n## Minor characters\n\n${minorLines.join("\n") || "(none)"}\n`;
  }

  // -------------------------------------------------------------------------
  // File writing
  // -------------------------------------------------------------------------
  async writeFoundationFiles(
    bookDir: string,
    output: ArchitectOutput,
    _numericalSystem: boolean = true,
    language: "ko" | "en" = "ko",
    mode: "init" | "revise" = "init",
  ): Promise<void> {
    const storyDir = join(bookDir, "story");
    const outlineDir = join(storyDir, "outline");
    const rolesDir = join(storyDir, "roles");
    const rolesMajorDir = join(rolesDir, "主要角色");
    const rolesMinorDir = join(rolesDir, "次要角色");

    await Promise.all([
      mkdir(storyDir, { recursive: true }),
      mkdir(outlineDir, { recursive: true }),
      mkdir(rolesMajorDir, { recursive: true }),
      mkdir(rolesMinorDir, { recursive: true }),
    ]);

    const writes: Array<Promise<void>> = [];

    const storyFrameBody = output.storyFrame ?? output.storyBible;
    const volumeMap = output.volumeMap ?? output.volumeOutline;
    const rhythmPrinciples = output.rhythmPrinciples ?? "";
    const roles = output.roles ?? [];
    const isPhase5Output = Boolean(output.storyFrame?.trim());

    if (mode === "revise" && !isPhase5Output) {
      throw new Error(
        "Architect revise mode produced legacy-format output (storyFrame empty). " +
        "The book's architecture files have NOT been modified.",
      );
    }

    if (mode === "revise") {
      await rm(rolesMajorDir, { recursive: true, force: true });
      await rm(rolesMinorDir, { recursive: true, force: true });
      await mkdir(rolesMajorDir, { recursive: true });
      await mkdir(rolesMinorDir, { recursive: true });
    }

    if (!isPhase5Output) {
      writes.push(writeFile(join(storyDir, "story_bible.md"), output.storyBible, "utf-8"));
      writes.push(writeFile(join(storyDir, "volume_outline.md"), output.volumeOutline, "utf-8"));
      writes.push(writeFile(join(storyDir, "book_rules.md"), output.bookRules, "utf-8"));
      writes.push(writeFile(
        join(storyDir, "character_matrix.md"),
        "# Character Matrix\n\n<!-- One ## section per character. Add new characters as new ## blocks. -->\n",
        "utf-8",
      ));

      if (mode === "init") {
        const currentStateSeed = output.currentState?.trim()
          ? output.currentState
          : ("# Current State\n\n> Seeded at book creation. Runtime state is appended by the consolidator after each chapter.\n");
        writes.push(writeFile(join(storyDir, "current_state.md"), currentStateSeed, "utf-8"));
        writes.push(writeFile(join(storyDir, "pending_hooks.md"), output.pendingHooks, "utf-8"));
        writes.push(writeFile(
          join(storyDir, "emotional_arcs.md"),
          "# Emotional Arcs\n\n| Character | Chapter | Emotional State | Trigger Event | Intensity (1-10) | Arc Direction |\n| --- | --- | --- | --- | --- | --- |\n",
          "utf-8",
        ));
      }

      await Promise.all(writes);
      return;
    }

    const storyFrame = storyFrameBody.trim();

    // Phase 5 primary prose files
    writes.push(writeFile(join(outlineDir, "story_frame.md"), storyFrame, "utf-8"));
    writes.push(writeFile(join(outlineDir, "volume_map.md"), volumeMap, "utf-8"));
    // Phase 5 consolidation: rhythm principles live inside the last paragraph
    // of volume_map. A separate 节奏原则.md / rhythm_principles.md file is only
    // written when the architect happened to produce a standalone block (legacy
    // 7-section output / foundation-reviewer round-trips that still split it
    // out). Skipping the empty write avoids 0-byte files that mislead the UI
    // and fight against the "no duplication" rule — readers who need the rhythm
    // content already pull it from volume_map's closing paragraph.
    if (rhythmPrinciples.trim()) {
      const rhythmFileName = "rhythm_principles.md";
      writes.push(writeFile(join(outlineDir, rhythmFileName), rhythmPrinciples, "utf-8"));
    }

    // Roles — one file per character
    for (const role of roles) {
      const targetDir = role.tier === "major" ? rolesMajorDir : rolesMinorDir;
      const safeName = role.name.replace(/[/\\:*?"<>|]/g, "_").trim();
      if (!safeName) continue;
      writes.push(writeFile(join(targetDir, `${safeName}.md`), role.content, "utf-8"));
    }

    // Compat shims — these are pointer files, not authoritative content.
    writes.push(writeFile(
      join(storyDir, "story_bible.md"),
      this.buildStoryBibleShim(language),
      "utf-8",
    ));
    writes.push(writeFile(
      join(storyDir, "character_matrix.md"),
      this.buildCharacterMatrixShim(roles, language),
      "utf-8",
    ));

    // Cleanup #1: volume_outline.md mirror removed. All readers now resolve
    // through readVolumeMap() in utils/outline-paths.ts, which prefers
    // outline/volume_map.md and falls back to legacy volume_outline.md for
    // books initialized before Phase 5.

    writes.push(writeFile(join(storyDir, "book_rules.md"), output.bookRules.trim() + "\n", "utf-8"));

    // Runtime state files.
    // Phase 5 consolidation: the architect no longer emits a current_state
    // section (only 3 genres — 港综同人/年代文/都市重生 — benefit from a
    // separate era anchor, and those fold naturally into story_frame.世界观底色).
    // We still write current_state.md with a seed placeholder so
    // isCompleteBookDirectory() sees it on first boot and the runtime
    // consolidator has a file to append each chapter's state into.
    // Per-character state lives in roles/*.Current_State; initial hook rows
    // live in pending_hooks with start_chapter=0. Legacy books / imports that
    // still produced the section keep their content as-is.
    if (mode === "init") {
      const currentStateSeed = output.currentState?.trim()
        ? output.currentState
        : ("# Current State\n\n> Seeded at book creation. Runtime state is appended by the consolidator after each chapter. Initial per-character state lives in roles/*.Current_State; load-bearing initial world facts live in pending_hooks rows with start_chapter=0.\n");
      writes.push(writeFile(join(storyDir, "current_state.md"), currentStateSeed, "utf-8"));
      writes.push(writeFile(join(storyDir, "pending_hooks.md"), output.pendingHooks, "utf-8"));
      writes.push(writeFile(
        join(storyDir, "emotional_arcs.md"),
        "# Emotional Arcs\n\n| Character | Chapter | Emotional State | Trigger Event | Intensity (1-10) | Arc Direction |\n| --- | --- | --- | --- | --- | --- |\n",
        "utf-8",
      ));
    }

    // Cleanup #2 (Option B): particle_ledger.md / subplot_board.md /
    // chapter_summaries.md are pure runtime logs appended by the writer's
    // settlement phase. The architect no longer seeds them here — mixing a
    // static "setting" seed with a runtime "append log" was the dual-purpose
    // mess that prompted the cleanup. If they don't exist yet, downstream
    // readers see the placeholder and the first chapter settlement creates
    // them naturally. The `_numericalSystem` parameter is kept for API
    // compatibility with existing callers.

    await Promise.all(writes);
  }

  /**
   * Reverse-engineer foundation from existing chapters.
   */
  async generateFoundationFromImport(
    book: BookConfig,
    chaptersText: string,
    externalContext?: string,
    reviewFeedback?: string,
    options?: { readonly importMode?: "continuation" | "series" },
  ): Promise<ArchitectOutput> {
    const { profile: gp, body: genreBody } =
      await readGenreProfile(this.ctx.projectRoot, book.genre);
    const resolvedLanguage = book.language ?? gp.language;
    const reviewFeedbackBlock = this.buildReviewFeedbackBlock(reviewFeedback, resolvedLanguage);

    const contextBlock = externalContext
      ? (`\n\n## External Instructions\n${externalContext}\n`)
      : "";

    const numericalBlock = gp.numericalSystem
      ? ("- The story uses a trackable numerical/resource system")
      : ("- No explicit numerical system");

    const isSeries = options?.importMode === "series";

    const continuationDirective = (isSeries
          ? `## Continuation Direction Requirements
The continuation portion must open up new narrative space — new conflict vector, new location, new time horizon. Ignite within 5 chapters; at least 50% fresh scenes.`
          : `## Continuation Direction
Naturally extend the existing arc. Advance existing conflicts, pay off planted hooks, introduce new complications organically.`);

    const systemPrompt = `You are a professional novel architect. Reverse-engineer a prose-density foundation from the source chapters and write the continuation path.${contextBlock}${reviewFeedbackBlock}
${(book.language ?? "ko") === "ko" ? koFoundationDirective() + "\n" : ""}

## Book metadata
- Title: ${book.title}
- Platform: ${book.platform}
- Genre: ${gp.name} (${book.genre})
- Target chapters: ${book.targetChapters}
- Chapter length: ${book.chapterWordCount}

## Genre body
${genreBody}

${numericalBlock}

${continuationDirective}

## Output contract
Follow the consolidated 5-section === SECTION: === layout: story_frame, volume_map, roles, book_rules, pending_hooks. Do NOT emit rhythm_principles or current_state — rhythm principles live in the last paragraph of volume_map; character initial status lives in roles.Current_State; initial hooks live in pending_hooks start_chapter=0 rows; era / setting anchors (only when the genre pins to a real year) are woven into story_frame's world-tonal-ground paragraph.

All prose must be derived from the source package. Do not invent settings. If the package says it is compressed, treat chapter catalog + excerpts as evidence for the foundation; the full chapters will be replayed later for detailed truth files. For volume_map, treat existing chapters as "review" (one paragraph) and continuation as prose chapter-level planning. Hook extraction must be complete for the evidence provided.

All output MUST be written in English.`;

    const userMessage = `Generate the complete foundation for an imported ${gp.name} novel titled "${book.title}". Write everything in English.\n\n${chaptersText}`;

    const response = await this.chat([
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ], { temperature: 0.5 });

    return this.parseSectionsWithRepair(response.content, resolvedLanguage);
  }

  async generateFanficFoundation(
    book: BookConfig,
    fanficCanon: string,
    fanficMode: FanficMode,
    reviewFeedback?: string,
  ): Promise<ArchitectOutput> {
    const { profile: gp, body: genreBody } =
      await readGenreProfile(this.ctx.projectRoot, book.genre);
    const reviewFeedbackBlock = this.buildReviewFeedbackBlock(reviewFeedback, book.language ?? "ko");

    const MODE_INSTRUCTIONS: Record<FanficMode, string> = {
      canon: "The plot takes place in a blank period of the original work or explores an angle the original never detailed. Do not change established canon facts.",
      au: "Mark the AU setting and its key divergence points from canon; after divergence, the timeline develops freely. Preserve each character's core personality.",
      ooc: "Mark where a character's personality starts to drift and what drives it. The drift must have a logical driver.",
      cp: "Plan the volume outline around the paired characters' relationship line. Every volume must include a relationship-progress beat.",
    };

    const systemPrompt = `You are a professional fanfic architect. Generate a prose-density foundation for a fanfic based on the parent work's canon.
${(book.language ?? "ko") === "ko" ? koFoundationDirective() + "\n\n" : ""}

## Fanfic mode: ${fanficMode}
${MODE_INSTRUCTIONS[fanficMode]}

## New-space requirement
Design an ORIGINAL narrative space for this fanfic — do not retell the parent plot:
1. Name the divergence point — story_frame must state where this work branches away from canon
2. Independent core conflict — volume_map's core conflict must be original
3. Ignite within 5 chapters
4. Scene freshness ≥ 50%
${reviewFeedbackBlock}

## Parent canon
${fanficCanon}

## Genre tonal ground
${genreBody}

## Output contract
Output strictly the merged 5 === SECTION: === blocks: story_frame / volume_map / roles / book_rules / pending_hooks. **Do NOT output rhythm_principles or current_state**: rhythm principles merge into volume_map's closing paragraph; character initial state goes to roles' current-state field; initial hooks go on pending_hooks startChapter=0 rows; environment/era anchors (only when the fanfic anchors to real years) weave into story_frame's world-tonal-ground paragraph — omit otherwise.

- Major characters must come from the parent canon
- Original supporting characters may be added, marked as "original"
- book_rules is an ordinary Markdown rules card; it must state the fanfic mode: ${fanficMode}
- Long-form prose rules live in story_frame; book_rules keeps executable rules only (protagonist, genre locks, fanfic mode, prohibitions)
- Protagonist arc lives only in roles/<protagonist>.md — never duplicate it in story_frame
- All outlines must be prose-dense`;

    const response = await this.chat([
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `请为标题为"${book.title}"的${fanficMode}模式同人小说生成基础设定。目标${book.targetChapters}章，每章${book.chapterWordCount}字。`,
      },
    ], { temperature: 0.7 });

    return this.parseSectionsWithRepair(response.content, book.language ?? "ko");
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  private buildReviewFeedbackBlock(
    reviewFeedback: string | undefined,
    language: "ko" | "en",
  ): string {
    const trimmed = reviewFeedback?.trim();
    if (!trimmed) return "";

    return `\n\n## Previous Review Feedback
The previous foundation draft was rejected. You must explicitly fix the following issues in this regeneration instead of paraphrasing the same design:

${trimmed}\n`;
  }

  private normalizeSectionName(name: string): string {
    return name
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[`"'*_]/g, " ")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  }

  private canonicalSectionNameFromHeading(heading: string): string | null {
    const normalized = this.normalizeSectionName(heading);
    if ([
      "story_frame",
      "story_bible",
      "story_foundation",
      "foundation",
    ].some((name) => normalized.includes(name))
      || /(故事框架|故事圣经|基础设定|世界框架|故事底座)/.test(heading)) {
      return "story_frame";
    }
    if ([
      "volume_map",
      "volume_outline",
      "outline",
      "plot_map",
    ].some((name) => normalized.includes(name))
      || /(分卷地图|卷纲|分卷大纲|章节地图|故事大纲)/.test(heading)) {
      return "volume_map";
    }
    if ([
      "roles",
      "characters",
      "character_cards",
    ].some((name) => normalized.includes(name))
      || /(角色设定|人物设定|角色卡|主要角色|角色|人物)/.test(heading)) {
      return "roles";
    }
    if ([
      "book_rules",
      "rules",
      "writing_rules",
    ].some((name) => normalized.includes(name))
      || /(本书规则|写作规则|运行规则|创作规则|规则卡)/.test(heading)) {
      return "book_rules";
    }
    if ([
      "pending_hooks",
      "hooks",
      "hook_ledger",
    ].some((name) => normalized.includes(name))
      || /(待回收钩子|待回收伏笔|伏笔表|钩子表|钩子|伏笔)/.test(heading)) {
      return "pending_hooks";
    }
    if ([
      "rhythm_principles",
      "rhythm",
    ].some((name) => normalized.includes(name))
      || /(节奏原则|节奏)/.test(heading)) {
      return "rhythm_principles";
    }
    if ([
      "current_state",
      "initial_state",
    ].some((name) => normalized.includes(name))
      || /(当前状态|初始状态)/.test(heading)) {
      return "current_state";
    }
    return null;
  }

  private stripTrailingAssistantCoda(section: string): string {
    const lines = section.split("\n");
    const cutoff = lines.findIndex((line) => {
      const trimmed = line.trim();
      if (!trimmed) return false;
      return /^(如果(?:你愿意|需要|想要|希望)|If (?:you(?:'d)? like|you want|needed)|I can (?:continue|next))/i.test(trimmed);
    });

    if (cutoff < 0) {
      return section;
    }

    return lines.slice(0, cutoff).join("\n").trimEnd();
  }

  private normalizePendingHooksSection(section: string, volumeMapRaw: string): string {
    const rows = section
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("|"))
      .filter((line) => !line.includes("---"))
      .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()))
      .filter((cells) => cells.some(Boolean));

    if (rows.length === 0) {
      return section;
    }

    const dataRows = rows.filter((row) => (row[0] ?? "").toLowerCase() !== "hook_id");
    if (dataRows.length === 0) {
      return section;
    }

    const language: "ko" | "en" = /[\u4e00-\u9fff]/.test(section) ? "ko" : "en";
    const normalizedHooks = dataRows.map((row, index) => {
      const rawProgress = row[4] ?? "";
      const normalizedProgress = this.parseHookChapterNumber(rawProgress);
      const seedNote = normalizedProgress === 0 && this.hasNarrativeProgress(rawProgress)
        ? (language === "ko" ? `初始线索：${rawProgress}` : `initial signal: ${rawProgress}`)
        : "";

      const phase7 = row.length >= 12;
      const phase6 = row.length >= 8;
      const noteCellIndex = phase7 ? 11 : phase6 ? 7 : 6;
      const notes = this.mergeHookNotes(row[noteCellIndex] ?? "", seedNote, language);

      const base: Record<string, unknown> = {
        hookId: row[0] || `hook-${index + 1}`,
        startChapter: this.parseHookChapterNumber(row[1]),
        type: row[2] ?? "",
        status: row[3] ?? "open",
        lastAdvancedChapter: normalizedProgress,
        expectedPayoff: row[5] ?? "",
        payoffTiming: phase6 ? row[6] ?? "" : "",
        notes,
      };

      if (phase7) {
        base.dependsOn = this.parseDependsOnCell(row[7] ?? "");
        base.paysOffInArc = (row[8] ?? "").trim();
        base.coreHook = this.parseBooleanCell(row[9]);
        const halfLife = this.parseOptionalInt(row[10]);
        if (halfLife !== undefined) base.halfLifeChapters = halfLife;
      }

      return base as unknown as StoredHook;
    });

    // Phase 7 hotfix 2: pre-promote seeds based on the three structural rules
    // that don't need runtime advanced_count (core_hook / depends_on /
    // cross_volume). advanced_count-based promotion is applied later by the
    // consolidator at volume boundaries.
    const volumeBoundaries = this.parseVolumeBoundariesForPromotion(volumeMapRaw);
    const allSeedStartChapters = new Map<string, number>(
      normalizedHooks.map((hook) => [hook.hookId, hook.startChapter]),
    );
    const promotionContext: PromotionContext = {
      volumeBoundaries,
      currentChapter: 0,
      advancedCounts: new Map(),
      allSeedStartChapters,
    };
    const promotedHooks = normalizedHooks.map((hook) => {
      const decision = shouldPromoteHook(hook, promotionContext);
      const status = !decision.promote && hook.lastAdvancedChapter <= 0
        ? this.normalizeDormantSeedStatus(hook.status, language)
        : hook.status;
      return { ...hook, status, promoted: decision.promote };
    });

    return renderHookSnapshot(
      promotedHooks as unknown as Parameters<typeof renderHookSnapshot>[0],
      language,
    );
  }

  /**
   * Parse `第N卷 (A-B章)` / `Volume N (chapters A-B)` headers from the
   * architect's volume_map prose. Best-effort: missing / unparseable blocks
   * return an empty list and cross-volume promotion simply never fires.
   */
  private parseVolumeBoundariesForPromotion(raw: string): ReadonlyArray<VolumeBoundary> {
    if (!raw) return [];
    const lines = raw.split("\n");
    const volumeHeader = /^(第[一二三四五六七八九十百千万零〇\d]+卷|Volume\s+\d+)/i;
    const rangePattern = /[（(]\s*(?:第|[Cc]hapters?\s+)?(\d+)\s*[-–~～—]\s*(\d+)\s*(?:章)?\s*[）)]|(?:第|[Cc]hapters?\s+)(\d+)\s*[-–~～—]\s*(\d+)\s*(?:章)?/i;

    const volumes: VolumeBoundary[] = [];
    for (const rawLine of lines) {
      const line = rawLine.replace(/^#+\s*/, "").trim();
      if (!volumeHeader.test(line)) continue;
      const rangeMatch = line.match(rangePattern);
      if (!rangeMatch) continue;
      const startCh = parseInt(rangeMatch[1] ?? rangeMatch[3] ?? "0", 10);
      const endCh = parseInt(rangeMatch[2] ?? rangeMatch[4] ?? "0", 10);
      if (startCh <= 0 || endCh <= 0) continue;
      const rangeIndex = rangeMatch.index ?? line.length;
      const name = line.slice(0, rangeIndex).replace(/[（(]\s*$/, "").trim();
      if (name.length > 0) {
        volumes.push({ name, startCh, endCh });
      }
    }
    return volumes;
  }

  private normalizeDormantSeedStatus(status: string | undefined, language: "ko" | "en"): string {
    const normalized = status?.trim().toLowerCase() ?? "";
    if (!normalized || /^(open|opened|active)$/i.test(normalized)) {
      return language === "ko" ? "暂缓" : "deferred";
    }
    return status?.trim() || (language === "ko" ? "暂缓" : "deferred");
  }

  private parseHookChapterNumber(value: string | undefined): number {
    if (!value) return 0;
    const match = value.match(/\d+/);
    return match ? parseInt(match[0], 10) : 0;
  }

  private parseDependsOnCell(value: string): ReadonlyArray<string> {
    const trimmed = value.trim();
    if (!trimmed) return [];
    const lower = trimmed.toLowerCase();
    if (lower === "none" || lower === "n/a" || lower === "-" || trimmed === "无") return [];
    const stripped = trimmed.replace(/^[\[\(]\s*/, "").replace(/\s*[\]\)]$/, "");
    return stripped
      .split(/[,，、\/]+/)
      .map((item) => item.trim().replace(/^\*\*(.+)\*\*$/, "$1").trim())
      .filter((item) => item.length > 0);
  }

  private parseBooleanCell(value: string | undefined): boolean {
    const normalized = (value ?? "").trim().toLowerCase();
    if (!normalized) return false;
    return /^(true|yes|y|是|核心|core|1|✓|✔)$/.test(normalized);
  }

  private parseOptionalInt(value: string | undefined): number | undefined {
    const normalized = (value ?? "").trim();
    if (!normalized) return undefined;
    const match = normalized.match(/\d+/);
    if (!match) return undefined;
    const parsed = parseInt(match[0], 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }

  private hasNarrativeProgress(value: string | undefined): boolean {
    const normalized = (value ?? "").trim().toLowerCase();
    if (!normalized) return false;
    return !["0", "none", "n/a", "na", "-", "无", "未推进"].includes(normalized);
  }

  private mergeHookNotes(notes: string, seedNote: string, language: "ko" | "en"): string {
    const trimmedNotes = notes.trim();
    const trimmedSeed = seedNote.trim();
    if (!trimmedSeed) {
      return trimmedNotes;
    }
    if (!trimmedNotes) {
      return trimmedSeed;
    }
    return language === "ko"
      ? `${trimmedNotes}（${trimmedSeed}）`
      : `${trimmedNotes} (${trimmedSeed})`;
  }
}
