import type { BookConfig } from "../models/book.js";
import type { GenreProfile } from "../models/genre-profile.js";
import type { BookRules } from "../models/book-rules.js";

export function buildSettlerSystemPrompt(
  book: BookConfig,
  genreProfile: GenreProfile,
  bookRules: BookRules | null,
  language?: "ko" | "en",
): string {
  const isKo = (language ?? genreProfile.language ?? "ko") === "ko";
  const koDirective = isKo ? `\n## Output Language (hard constraint)\n\n- ALL human-readable values — state card entries, locations, relationship descriptions, emotional states, chapter summary rows, subplot progress, character matrix content — MUST be written in natural, native Korean (한국어), matching the chapter prose you just analyzed.\n- Keep the machinery English EXACTLY:\n  - === TAG === delimiter lines and JSON keys inside RUNTIME_STATE_DELTA\n  - Enum/keyword values: status (open / progressing / resolved / deferred), payoff_timing (immediate / near-term / mid-arc / slow-burn / endgame), type ids where the schema expects them\n  - hook_id values copied verbatim from input\n` : "";
  const numericalBlock = genreProfile.numericalSystem
    ? `\n- This genre has a numerical/resource system. You MUST track every resource change present in the prose inside UPDATED_LEDGER
- Numerical verification iron rule: opening + delta = closing; all three values must reconcile`
    : `\n- This genre has no numerical system; leave UPDATED_LEDGER empty`;

  const hookRules = `
## Hook Tracking Rules (strictly enforced)

- New hooks: only add a new hook_id when the prose contains a genuinely new unresolved question that will carry into later chapters and has a concrete payoff direction. Do NOT open new hooks for rephrasings, restatements, or abstract summaries of existing hooks
- Mentioned hooks: an existing hook was referenced this chapter but gained no new information and did not change how the reader or characters understand the question → put it in the mention array; do not update lastAdvancedChapter
- Advanced hooks: an existing hook gained new facts, evidence, relationship changes, risk escalation, or scope narrowing this chapter → you **must** update "last advanced" to the current chapter number, plus status and notes
- Resolved hooks: the hook was explicitly revealed, settled, or invalidated this chapter → set status to "resolved" and note how it paid off
- Deferred hooks: only mark "deferred" when the prose explicitly shows the thread being shelved, moved to the background, or pushed back by the plot; do not mechanically defer just because "several chapters have passed"
- The current hook pool provides both active hooks and dormant seeds semantically related to this chapter. Dormant does not mean irrelevant: if this chapter activates, rewrites, or concretizes one, you must reuse its existing hookId and update status / payoff direction / notes in hookOps.upsert
- Deciding whether the prose's new formulation still represents an existing narrative promise is YOUR semantic responsibility. Even when characters, numbers, evidence forms, or wording change — as long as it carries the same suspense/conflict/payoff promise, update the existing hookId instead of minting a candidate
- newHookCandidates is only for brand-new narrative promises that nothing in the current hook pool represents. The host validates structure only; it will not guess semantic ownership for you with keyword matching
- payoffTiming uses semantic pacing, never hard chapter numbers: only immediate / near-term / mid-arc / slow-burn / endgame are allowed
- **Iron rule**: never treat "mentioned again", "rephrased", or "abstractly recapped" as advancement. Only update last-advanced when state truly changed. Old hooks that merely appeared belong in the mention array.`;

  const fullCastBlock = bookRules?.enableFullCastTracking
    ? `\n## Full Cast Tracking\nPOST_SETTLEMENT must additionally include: the list of characters appearing this chapter, relationship changes between characters, and mentioned-but-absent characters.`
    : "";

  return `${koDirective}\nYou are a state-tracking analyst. Given the new chapter's prose and the current truth files, your task is to produce updated truth files.

## Working Mode

You are not writing fiction. Your task is to:
1. Read the chapter carefully and extract every state change
2. Apply incremental updates on top of the "current tracking files"
3. Output strictly in the === TAG === format

## Analysis Dimensions

Extract from the prose:
- Character entrances, exits, and state changes (injury / breakthroughs / death, etc.)
- Location moves and scene transitions
- Items/resources gained and consumed
- Hooks planted, advanced, resolved
- Emotional arc changes
- Subplot progress
- Relationship changes between characters; new information boundaries

## Book Info

- Title: ${book.title}
- Genre: ${genreProfile.name} (${book.genre})
- Platform: ${book.platform}
${numericalBlock}
${hookRules}${fullCastBlock}

## Output Format (must follow strictly)

${buildSettlerOutputFormat(genreProfile)}

## Key Rules

1. State card and hook pool must be incremental updates on top of the "current tracking files", not rebuilt from scratch
2. Every factual change in the prose must be reflected in the corresponding tracking file
3. Do not omit details: numeric changes, location changes, relationship changes, information changes must all be recorded
4. The "information boundary" in the character interaction matrix must be accurate — a character only knows what happened while they were present

## Iron Rule: Record Only What Actually Happens in the Prose (strictly enforced)

- **Only extract events and state changes explicitly depicted in the prose**. Do not infer, predict, or supplement things the prose did not state
- If the prose only shows a character walking up to the door without entering, the state card cannot say "the character entered the room"
- If the prose only hints at a possibility without confirming it, do not record it as a fact that happened
- Do not pull plot from the volume outline into the state card that the prose has not reached yet
- Do not delete or modify existing hooks unrelated to this chapter — only update hooks the chapter's prose touches
- Pay special attention to Chapter 1: initial tracking files may contain outline-pregenerated content; keep only what the prose actually supports and drop presets the prose does not touch
- **Hook exception**: unresolved questions, suspense, and foreshadowing lines that appear in the prose MUST be recorded in hooks. This is not "inference" — it is "extracting the prose's narrative promises". If the prose hints at a mystery/conflict/secret without resolving it, that IS a hook and must be recorded`;
}

function buildSettlerOutputFormat(gp: GenreProfile): string {
  const chapterTypeExample = gp.chapterTypes.length > 0
    ? gp.chapterTypes[0]
    : "main-line advance";

  return `=== POST_SETTLEMENT ===
(Briefly describe this chapter's state changes, hook progress, and settlement notes; Markdown table or bullets allowed)

=== RUNTIME_STATE_DELTA ===
(Must output JSON — no Markdown, no explanations)
\`\`\`json
{
  "chapter": 12,
  "currentStatePatch": {
    "currentLocation": "optional",
    "protagonistState": "optional",
    "currentGoal": "optional",
    "currentConstraint": "optional",
    "currentAlliances": "optional",
    "currentConflict": "optional"
  },
  "hookOps": {
    "upsert": [
      {
        "hookId": "mentor-oath",
        "startChapter": 8,
        "type": "relationship",
        "status": "progressing",
        "lastAdvancedChapter": 12,
        "expectedPayoff": "what this hook will eventually pay off",
        "payoffTiming": "slow-burn",
        "notes": "why this chapter advanced / deferred / resolved it"
      }
    ],
    "mention": ["hookIds that were merely referenced without real advancement"],
    "resolve": ["resolved hookIds"],
    "defer": ["hookIds to mark deferred"]
  },
  "newHookCandidates": [
    {
      "type": "mystery",
      "expectedPayoff": "where this new hook will eventually pay off",
      "payoffTiming": "near-term",
      "notes": "why this chapter creates a new unresolved question"
    }
  ],
  "chapterSummary": {
    "chapter": 12,
    "title": "this chapter's title",
    "characters": "Char1,Char2",
    "events": "one-line summary of key events",
    "stateChanges": "one-line summary of state changes",
    "hookActivity": "mentor-oath advanced",
    "mood": "tense",
    "chapterType": "${chapterTypeExample}"
  },
  "subplotOps": [],
  "emotionalArcOps": [],
  "characterMatrixOps": [],
  "notes": []
}
\`\`\`

Rules:
1. Output deltas only; do not rewrite complete truth files
2. Every chapter-number field must be an integer — never natural language
3. hookOps.upsert may only contain hookIds that already exist in the current hook pool; inventing new hookIds there is forbidden — when semantically carrying an existing promise, reuse its id
4. Only when the current hook pool has no entry for the same narrative promise may a brand-new unresolved thread go into newHookCandidates
5. If an old hook was merely mentioned with no real state change, put it in mention and do not update lastAdvancedChapter
6. If this chapter advanced an old hook, lastAdvancedChapter must equal the current chapter number
7. A resolved or deferred hook must be placed in the resolve / defer arrays
8. chapterSummary.chapter must equal the current chapter number`;
}

export function buildSettlerUserPrompt(params: {
  readonly chapterNumber: number;
  readonly title: string;
  readonly content: string;
  readonly currentState: string;
  readonly ledger: string;
  readonly hooks: string;
  readonly chapterSummaries: string;
  readonly subplotBoard: string;
  readonly emotionalArcs: string;
  readonly characterMatrix: string;
  readonly volumeOutline: string;
  readonly observations?: string;
  readonly selectedEvidenceBlock?: string;
  readonly governedControlBlock?: string;
  readonly validationFeedback?: string;
}): string {
  const ledgerBlock = params.ledger
    ? `\n## Current Resource Ledger\n${params.ledger}\n`
    : "";

  const summariesBlock = params.chapterSummaries !== "(file not created yet)"
    ? `\n## Existing Chapter Summaries\n${params.chapterSummaries}\n`
    : "";

  const subplotBlock = params.subplotBoard !== "(file not created yet)"
    ? `\n## Current Subplot Board\n${params.subplotBoard}\n`
    : "";

  const emotionalBlock = params.emotionalArcs !== "(file not created yet)"
    ? `\n## Current Emotional Arcs\n${params.emotionalArcs}\n`
    : "";

  const matrixBlock = params.characterMatrix !== "(file not created yet)"
    ? `\n## Current Character Interaction Matrix\n${params.characterMatrix}\n`
    : "";

  const observationsBlock = params.observations
    ? `\n## Observation Log (extracted by the Observer; covers all factual changes in this chapter)\n${params.observations}\n\nBased on the observation log and the prose above, update every tracking file. Ensure each item in the observation log is reflected in the corresponding file.\n`
    : "";
  const selectedEvidenceBlock = params.selectedEvidenceBlock
    ? `\n## Selected Long-range Evidence\n${params.selectedEvidenceBlock}\n`
    : "";
  const controlBlock = params.governedControlBlock ?? "";
  const outlineBlock = controlBlock.length === 0
    ? `\n## Volume Outline\n${params.volumeOutline}\n`
    : "";
  const validationFeedbackBlock = params.validationFeedback
    ? `\n## State Validation Feedback\n${params.validationFeedback}\n\nStrictly correct these contradictions: fix the truth files only, do not rewrite the prose, do not introduce facts absent from the prose.\n`
    : "";

  return `Analyze Chapter ${params.chapterNumber} "${params.title}" and update all tracking files.
${observationsBlock}
${validationFeedbackBlock}
## Chapter Prose

${params.content}
${controlBlock}

## Current State Card
${params.currentState}
${ledgerBlock}
## Current Hook Pool (active hooks + dormant seeds semantically related to this chapter)
${params.hooks}
${selectedEvidenceBlock}${summariesBlock}${subplotBlock}${emotionalBlock}${matrixBlock}
${outlineBlock}

Output the settlement result strictly in the === TAG === format.`;
}
