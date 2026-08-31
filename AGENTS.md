# AGENTS.md — InkOS Fork Maintenance Guide

> This fork (`laksumi7/inkos`, branch `feat/korean-support`) adapts **InkOS v1.8.0**
> (upstream: https://github.com/Narcooo/inkos) to write **Korean web novels** with
> **English prompts** and a **local LLM (gemma4)**. Read this before touching anything.

---

## 1. What this project is

InkOS is an AI story-creation pipeline: architect → planner → writer → auditor →
reviser → settler → consolidator, plus interactive-film / play / short-fiction /
translation runners. It ships as a pnpm monorepo:

```
packages/core    @actalk/inkos-core    agents, pipelines, prompts, state governance
packages/cli     @actalk/inkos         CLI + TUI + agent-session (hermes entry point)
packages/studio  @actalk/inkos-studio  React web workbench
```

- Node ≥ 22, pnpm ≥ 9.
- Tests use vitest with **mocked LLMs** (`vi.spyOn(agent, "chat")` and the offline
  `INKOS_AGENT_LLM_STUB`). No API key or network needed for tests.

## 2. The Korean-support design (read this first)

The fork replaces the writing language `"zh"` with `"ko"`:

- `WritingLanguage = "ko" | "en"` (was `"zh" | "en"`) — `core/src/utils/language.ts`
- `LengthCountingMode`: `"ko_chars"` (non-whitespace char count) | `"en_words"`
- Default chapter length: `DEFAULT_CHAPTER_LENGTH_KO = 3000` chars, `_EN = 2000` words
- All **prompts are English-only**. Every former `language === "en" ? EN : ZH`
  branch was collapsed to its EN branch. Chinese prompt text was deleted.
- `inferLanguage()` detects Hangul (`가-힣`) → returns `"ko"`; Latin-dominant → `"en"`.

### Language flow rules (memorize these)

| Concern | ko behavior |
|---|---|
| Prompt selection | Always the EN variant |
| Length counting | `ko_chars` (like old zh: chars, not words) |
| Short-paragraph threshold | 35 chars (the old zh value), not the EN 120-word one |
| Payoff-timing labels (hook ledger) | Korean: 즉시/근거리/중반/장기/종반 (`hook-lifecycle.ts`) |
| AI-tell detection word lists | Korean lists in `ai-tells.ts` (HEDGE_WORDS.ko, TRANSITION_WORDS.ko) |
| UI strings (CLI) | Korean in `cli/src/localization.ts` |

If you add a new prompt section or agent, write it in **English only** and do not
introduce `zh` branches again.

## 3. Key files (Korean-support touchpoints)

| File | Why it matters |
|---|---|
| `core/src/utils/language.ts` | `WritingLanguage`, `inferLanguage()` (Hangul detection) |
| `core/src/utils/length-metrics.ts` | `ko_chars`, `DEFAULT_CHAPTER_LENGTH_KO`, `formatLengthCount` (`자` unit) |
| `core/src/models/length-governance.ts` | `LengthCountingModeSchema = ["ko_chars","en_words"]` |
| `core/src/models/book.ts` | book.json schema: `language: z.enum(["ko","en"])` |
| `core/src/models/genre-profile.ts` | same enum for genre profiles |
| `core/src/agents/ai-tells.ts` | **Korean** hedge/transition word lists + ko descriptions |
| `core/src/utils/hook-lifecycle.ts` | Korean payoff-timing labels |
| `core/src/agents/writer-prompts.ts` | rewritten English-only writer system/user prompt |
| `core/src/agents/settler-prompts.ts` | rewritten English-only settlement prompts |
| `core/src/agents/reviser.ts` | English revision prompts; MODE_DESCRIPTIONS translated |
| `core/src/agents/polisher.ts` | unified `buildSystemPrompt()` (English) |
| `core/src/agents/planner-prompts.ts` | zh planner constants deleted; EN constants are canonical |
| `cli/src/localization.ts` | CLI messages: `{ ko: "한국어", en: "English" }` |
| `.env` | LLM endpoint wiring (see §5) |
| `scripts/dev-tunnel.sh` | SSH tunnel to the local llama.cpp server |

## 4. Build & test

```bash
pnpm install                      # once
pnpm -r test                      # full suite: 2,669 tests must pass
pnpm --filter @actalk/inkos-core build      # rebuild core dist (CLI tests need this)
cd packages/cli && pnpm run build           # cli dist/index.js (integration tests need it)
```

Always run `pnpm -r test` before committing. The three suites:
- `packages/core` — 1,856 tests
- `packages/cli` — 233 tests (incl. real CLI integration via `dist/index.js`)
- `packages/studio` — 580 tests

## 5. LLM routing (2026-08-29: external writer + provider fallback chain)

Owner moved the writer to the **external** Gemini (AI Studio) OpenAI-compatible
endpoint, with a provider fallback chain for gemma-4 calls. Per the 2026-08-29
session:

| Role | Provider / model | Notes |
|---|---|---|
| Writer / reviser (creative) | aistudio `gemma-4-31b-it` (OpenAI-compat `/v1beta/openai`) | `modelOverrides` in each project's `inkos.json`, key via `GEMINI_API_KEY` |
| Architect / auditor / chapter-analyzer / **planner** (judgement) | local `qwen38nf` @ `192.168.55.42:8083` | key via `INKOS_LLM_API_KEY` |
| Studio default (chat + uncovered agents) | openrouter `nvidia/nemotron-3-ultra-550b-a55b:free` | set via Studio UI; openrouter picker list pruned to `:free` only |

### Gemma4 fallback chain (`core/src/llm/fallback.ts`)

Any chat call whose model matches `isGemma4FallbackModel()` retries across
providers before failing, then loops the whole chain every 5 min until success:

1. current primary (5 attempts, backoff 3/8/20/45 s)
2. aistudio (native google-generative-ai)
3. openrouter `google/gemma-4-31b-it:free`
4. ollama cloud `gemma4:31b` (all three IDs verified live 2026-08-29)

Fallback engages on: 429/5xx/404, rate-limit phrasing, stream inactivity
(`produced no event`), empty stream (`usage=0+0`), conn-refused/DNS. Skipped
when: `retry:false` (doctor probes), deltas already streamed to the UI
(mid-stream death), or the model isn't gemma-4.

Owner-known pitfall: `resolveOverride` historically inherited the **base
service** into override clients, so a Studio chat model (openrouter) leaked into
writer calls (wrong model id -> 404 per call). Fixed: override clients use
`service: "custom"` with the override's own baseUrl.

API keys for the chain live in `~/.inkos/.env` (GEMINI/GOOGLE/OPENROUTER/OLLAMA
API keys — copied from the Hermes env on 2026-08-29).

Historical note (2026-08-27, superseded 2026-08-29): all agents ran against
local llama.cpp servers on h3family — writer was local `gemma4`@8081 and
judgement `qwen38`@8082. Today the writer moved to the external aistudio
endpoint (table above), judgement models live on 8083 (`qwen38nf`), and the old
`~/.inkos/.env` `INKOS_LLM_*` block is gone — that file now only carries
provider API keys for the fallback chain.

Notes:
- `h3family` hostname on the Pi5 currently resolves via Tailscale magic DNS
  (100.x), which is firewalled at h3family — **use the LAN IP `192.168.55.42`**,
  not the `h3family` hostname, in all configs.
- The model server binds `0.0.0.0`, so LAN-direct works; the SSH tunnel
  (`inkos-tunnel` / `inkos-studio` systemd services) was **removed** on
  2026-08-27 — do not restart it.
- Local generation speed ≈ 10–15 t/s. Long chapter generation takes minutes;
  that is expected.
- Studio pitfall: the write pipeline MUST read `modelOverrides` from
  `inkos.json`, never the chat session's model — see the pitfall note above.
- localhost/private endpoints skip API-key validation (`llm-endpoint-auth.ts`).

### Per-book model routing (2026-08-31: Default vs book — commercial vs hobby)

Owner wants **commercial books = premium models, hobby/pilot = local**. Workspace-level `modelOverrides` alone made all books share one set. Now:

- **Default (workspace)** — the template for new books and the fallback when a per-book slot is empty or a model fails.
  - Chat default: `auto:agent` @ `192.168.55.43:3001` (Freellm-3001, `FREELLM_API_KEY`) — Studio Chat + uncovered agents.
  - Default workers (6): `writer/reviser` → `auto:writer@3001`, `architect/planner/auditor/chapter-analyzer` → `qwen38nf@192.168.55.42:8083` (16k thinking).
  - Stored in `workspace/inkos.json` → `llm.defaultModel` (chat) + `llm.services[]` (4 customs: Gemma4-8081, Qwen38-8082, Qwen38NF-8083, Freellm-3001) + `modelOverrides` (6).
- **Per-book overrides** — `books/<id>/model-overrides.json` (new). `GET/PUT /api/v1/books/:id/model-overrides` in `studio/src/api/server.ts`. `buildPipelineConfig({bookIdForSettings})` merges `bookOverrides ⊃ workspaceOverrides` — per-book wins, missing slots inherit Default, and per-book file missing → pure Default.
  - `하베스트(book-mt9r89rv)` (commercial): 6 workers → `auto:writer@3001` / `qwen38nf@8083` (currently same as Default; swap to `openrouter:nvidia/...` for paid premium when needed).
  - `LOF(lof)` (hobby): `writer/reviser` → `gemma4@8081`, others → `qwen38nf@8083` — local-only, recreated after `book create` wiped the old dir.
- **Studio UI** — `ProjectSettings.tsx` `Agent Model Routing` card now has a **scope dropdown**: `Default(모든 책 기본) / 하베스트 / LOF` (from `GET /books`). Default scope shows chat 1 + Default 6; book scope shows that book's 6 with `→ Default 상속` badges and saves to the book file. All model pickers are dropdowns grouped by connected service (`buildGrouped()` merges `modelsByService` + `servicesConfig` fallback for local `apiKeyOptional` customs), so `auto:agent/code/writer/default` from Freellm-3001 now appears correctly. Previous bug where `baseUrl` stuck to old service on model change fixed (now `baseUrlMap[svc] ?? existing`).
- **Server fix** — `GET /services/models/custom` now returns configured `auto:*`/`gemma4`/`qwen38*` even without a saved secret when the endpoint is private (192.168.x.x), so ChatPage and ProjectSettings both see Freellm-3001.
- **Data repair** — `workspace/inkos.json` Default workers corrected (`auto:writer@3001` not 8081, `qwen38nf@8083` not 8082), `harvest` book file corrected from `openrouter.ai` mismatched baseUrls to `3001/8083`, `workspace` Freellm service added.

### Manual writer mode: `export-next` (2026-08-30, owner workflow)

Export Next (Dashboard book card / BookDetail) dumps the writer prompts into ONE
file — `<책제목>_chapter_NNNN_order.md` — without calling the writer LLM and
without touching story truth files. The planner still runs (its intent/plan is
part of the context) and is routed to 8083.

- File layout: system prompt at the very top, then the user prompt (goal, scenes,
  hooks, length 4000-6000자), then a one-line nudge. Paste/upload the whole file
  to any web LLM as-is — no need to explain PARTs.
- Output contract: the web LLM must return the three blocks
  (`=== PRE_WRITE_CHECK ===` / `=== CHAPTER_TITLE ===` / `=== CHAPTER_CONTENT ===`).
  A fallback parser exists but block structure keeps settlement clean.
- Bring the draft back to pi → parse-check → settlement/audit/repair/persist
  continue exactly like a normal write-next.
- Files land in `books/<id>/exports/chapter-N/` AND are mirrored to
  `INKOS_EXPORT_COPY_DIR` (= /mnt/datacenter/mnt/datacenter/tmp/novel, the
  h3family data disk surfaced as \\192.168.55.42\datacenter). Also served as a
  one-click download: GET `/api/v1/books/:id/export-download?chapter=N`.
- Do NOT re-export while the owner is writing from the current order file —
  a re-run reuses the existing intent, but regeneration would change the prompts
  mid-workflow.

### Agent operating procedure — write-next vs export-next (2026-08-30)

Operating agents (pi/hermes) follow exactly one of two flows:

**Owner says "write next" (full automatic pipeline):**
1. Trigger: web Write Next button, or `inkos write next <bookId>` from the project dir.
2. Monitor `.studio.log` (Stage / Phase / `gemma4 fallback` lines). Writer model is
   external aistudio with the fallback chain — do NOT intervene on transient
   429/5xx/404/empty-stream errors; the chain rescues them.
3. Report the chapter file + audit result. Owner reviews (needs-review status).

**Owner says "export next" (manual writer mode — owner writes via web LLM):**
1. Trigger: web Export button, or POST `/api/v1/books/:id/export-next`.
   Planner runs on 8083; the writer LLM is never called; truth files untouched.
2. Deliver the order file to the owner: `exports/chapter-N/<제목>_chapter_NNNN_order.md`
   (auto-downloaded in web UI + mirrored to datacenter/tmp/novel).
3. Owner writes the chapter in a web LLM and drops the draft back into the mirror
   dir. On receiving it the agent VERIFIES ONLY (no pipeline run without owner go):
   - three === blocks present; ko_chars within hard range; title; Korean text;
   - continuity facts vs plan / pending_hooks; Do-not list respected;
   - mechanical noise (md escapes `\=`, `\_`, paragraph `[N]` markers) is
     conversion residue — strip it; NOT a rule violation.
4. Owner go → inject the draft and continue the pipeline (settlement → audit →
   repair → persist). No dedicated import endpoint yet — wire it per session.
5. Never re-export while the owner is writing from the current order file.

## 6. Using it (and hermes integration)

Create a project, then write:

```bash
inkos init my-novel          # creates inkos.json (set "language": "ko")
inkos book create --title "제목" --genre progression --lang ko
inkos write next <bookId>
```

For hermes/OpenClaw-style agents the preferred entry point is the shared
conversation session (same executor as TUI/Studio):

```bash
inkos interact --json --message "..."
```

`skills/SKILL.md` at the repo root is the standard SKILL.md package hermes can load;
it documents tool surfaces and confirmation gates. Keep that file in sync when you
change CLI commands.

Book-level setting lives in `<project>/inkos.json` → `"language": "ko"`.

## 7. Upstream update playbook (IMPORTANT)

Upstream evolves continuously. Our branch diverges mainly by *deleting* Chinese
prompt text — so merges will conflict. Standard procedure:

```bash
git remote add upstream https://github.com/Narcooo/inkos.git   # once
git fetch upstream
git merge upstream/main        # resolve conflicts, then run full test suite
```

Conflict resolution rules:

1. **Prompt content**: always keep OUR version (English-only). If upstream added a
   brand-new zh/en branch pair, take the **en side** and drop the zh side.
2. **Logic fixes** (parsing, state, retrieval): prefer UPSTREAM unless we changed the
   same lines for language reasons.
3. After merging, re-check the language hotspots below and re-run `pnpm -r test`.

### Post-merge checklist (grep audit)

```bash
# any NEW writing-language branches introduced upstream?
grep -rn '"zh" | "en"' packages/*/src --include="*.ts" | grep -v __tests__
grep -rn '=== *"en"' packages/*/src --include="*.ts" | grep -v __tests__   # inspect each: prompt-selection? collapse to EN. counting/threshold? keep branch.
grep -rln 'zh_chars' packages/*/src | grep -v __tests__                    # should be none outside length-metrics history
# any new zh-keyed i18n maps?
grep -rn 'zh:' packages/studio/src packages/cli/src | grep -v __tests__
```

Classification heuristic used throughout this fork:

- If the false-branch of `cond === "en" ? A : B` contains CJK text → collapse to `A`.
- If both sides are behavior tokens (`"en_words" : "ko_chars"`, thresholds, lang tags)
  → KEEP the branch; ko takes the char-based side.

### Known acceptable CJK remnants (do NOT "fix" blindly)

- Parser regex aliases recognizing legacy Chinese model output
  (`continuity.ts` dimension regexes, `script-storyboard.ts` heading/prompt-line
  patterns like `提示词`, `第N卷`). They are input-tolerance, not output.
- Legacy on-disk paths `roles/主要角色/`, `roles/次要角色/` — actual directory names
  created by older books; renaming breaks existing projects.
- Comments in some upstream-derived files. Cosmetic; translate opportunistically.

### Remaining TODOs (documented debt)

- Studio UI (`use-i18n.ts` ~335 keys and other `{zh,en}` maps): values still Chinese
  under the renamed `ko:` key in a few spots; `use-i18n.t()` falls back to English
  when a ko string is missing. Translate incrementally as UI usage grows.
- `writing-methodology.ts`, `fanfic-canon-importer.ts`, parts of `composer.ts`,
  `runner.ts`, `agent-system-prompt.ts` still contain embedded Chinese reference
  material or zh-side branches that are unreachable for ko books. Clean up lazily.
- `sensitive-words.ts` is China-politics-focused. Consider a separate Korean-market
  block list if publishing targets require it.
- Optional future hardening: dedicated Korean spell/spacing checks in
  `post-write-validator.ts` (currently relies on reviewer-model judgment + ai-tells lists).

## 8. QA additions for Korean (current state)

- `ai-tells.ts`: dim 20–23 structural detectors are language-aware; Korean hedge
  words (아마도, 어쩌면, 무언가…) and transitions (그러나, 하지만…) feed density checks.
- Continuity auditor dimensions include lexical fatigue + AI-tell markers; the ko
  path uses the Korean lists above.
- Final human review is assumed (owner reads every chapter). Do not add aggressive
  auto-rewrite rules based on orthography heuristics without owner sign-off.

## 9. Conventions for future agents working here

- Never reintroduce `language === "zh"` branches. New code: English strings, ko-aware
  data lists where detection needs them.
- When touching prompts, update BOTH the builder and its test file
  (`src/__tests__/writer-prompts.test.ts`, `planner-prompts.test.ts`, …). Tests assert
  exact English phrases.
- Chapter-length units: ko/en render `자`; en renders `words`. Don't hardcode units.
- Commit style follows upstream conventional commits (`feat:`, `fix:`, `docs:` …).

## 10. Studio UI — Dashboard 2×2 & Chapter Timeline (2026-08-30)

- **Dashboard book cards** now use a 2×2 grid: `[export next] [write next]` / `[check detail → nav.toBookSettings] [statistics → nav.toAnalytics]` (`Dashboard.tsx`). `check detail` is `bg-amber-500` (light) to stand out; keep it muted yellow, not bright `400`.
- **Chapter timeline popup**: `ChapterTimeline.tsx` + `GET /books/:id/chapters/:num/timeline` (`server.ts`). Timeline merges `plan.md / intent.md / trace.json / context.json / run.json + index.json auditIssues/lengthTelemetry/tokenUsage + versions`. Shown via `History` button in `ChapterReader` top bar (`타임라인`) and as a persistent blue History button in `BookDetail`'s chapter table (always visible, not hover-only). Dialog uses `ui/dialog` (Base UI).
- **Font**: `Nanum Gothic` from `/mnt/nvme/tmp/nanum-gothic.zip` copied to `public/fonts/` + `public/fonts.css` (`@font-face` 400/300/700/800) and linked in `index.html`. `index.css` `--font-serif/sans` now prioritize `Nanum Gothic`. Extra `<style>` in `index.html` forces `body/h1..h4` to Nanum Gothic. `public/fonts/*` is served via `server.ts` static handlers for `/fonts/*` and `/fonts.css` (previously only `/assets/*` was served, so `/fonts.css` fell through to SPA fallback).
- **First-letter**: removed `first-letter:text-2xl first-letter:font-bold first-letter:text-primary/40` from `ChapterReader.tsx` paragraphs — now plain `font-serif text-lg`.
- **Stale session cleanup**: deleted `workspace/.inkos/sessions/1788002580117-puhay8.jsonl` (`book-mt8kzs65`) that caused `GET /books/book-mt8kzs65 404` and blank `ProjectSettings`. `StateManager` now writes `chapters/*.model.json` per chapter (`writer.ts`) for timeline's model signature.
- **Build**: `public/fonts/*` and `public/fonts.css` are copied to `dist/` on `vite build`; `index.html`'s new link ensures cache-bust via hashed `index-*.js` (`CqWIlrk0.js` → `CdTXWe52.js` → `CqWIlrk0.js` etc.). Hard refresh required after deploy.
