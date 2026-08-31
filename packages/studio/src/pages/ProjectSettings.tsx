import { useEffect, useRef, useState } from "react";
import { Bell, Bot, FileText, FolderUp, MessageSquare, Radar, RotateCcw, Search, Settings2, Plus, Trash2 } from "lucide-react";
import { fetchJson, postApi, putApi, useApi } from "../hooks/use-api";
import { usePreferencesStore } from "../store/preferences";
import type { Theme } from "../hooks/use-theme";
import type { TFunction } from "../hooks/use-i18n";
import { useColors } from "../hooks/use-colors";
import {
  buildDetectionConfig,
  buildNotifyChannel,
  DEFAULT_DETECTION,
  detectionDraftFromConfig,
  notifyDraftFromChannel,
  NOTIFY_TYPES,
  type DetectionDraft,
  type NotifyChannelDraft,
  type NotifyType,
  type OverrideRow,
} from "./project-settings-model";
import {
  serializeSkillFolder,
  type StudioSkill,
} from "./skill-ui-state";
import { useServiceStore } from "../store/service";
import {
  groupPromptPacksForDisplay,
  type PromptPacksResponse,
} from "./prompt-pack-ui-state";

interface Nav {
  toDashboard: () => void;
  toServices: () => void;
}

type NoticeTone = "success" | "error" | "info";

interface SkillsResponse {
  readonly skills: ReadonlyArray<StudioSkill>;
  readonly diagnostics?: ReadonlyArray<{ readonly path?: string; readonly message?: string }>;
}

interface ResearchSearchDraft {
  readonly enabled: boolean;
  readonly provider: "tavily" | "custom";
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly apiKeyEnv: string;
}

const DEFAULT_RESEARCH_SEARCH: ResearchSearchDraft = {
  enabled: false,
  provider: "tavily",
  baseUrl: "",
  apiKey: "",
  apiKeyEnv: "TAVILY_API_KEY",
};

// Smooth open/close via grid-template-rows (same trick as the sidebar).
function Collapse({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
      <div className="overflow-hidden">{children}</div>
    </div>
  );
}

function SettingsCard({
  title,
  description,
  icon,
  children,
}: {
  title: string;
  description: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-border/50 bg-card/70 p-5 shadow-sm space-y-4">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-xl bg-primary/10 p-2 text-primary">{icon}</div>
        <div>
          <h2 className="text-base font-bold">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

const fieldClass = "w-full rounded-lg border border-border bg-secondary/30 px-3 py-2 text-sm outline-none focus:border-primary/50";

export function ProjectSettings({ nav, theme, t }: { nav: Nav; theme: Theme; t: TFunction }) {
  const c = useColors(theme);
  const isZh = t("nav.connected") === "\u5DF2\u8FDE\u63A5";
  const { data: overridesData, refetch: refetchOverrides } = useApi<{ overrides: Record<string, unknown> }>("/project/model-overrides");
  const { data: defaultModelData, refetch: refetchDefaultModel } = useApi<{ service: string | null; defaultModel: string | null }>("/project/default-model");
  const { data: researchSearchData, refetch: refetchResearchSearch } = useApi<{ researchSearch: Partial<ResearchSearchDraft> }>("/project/research-search");
  const { data: notifyData, refetch: refetchNotify } = useApi<{ channels: unknown[] }>("/project/notify");
  const { data: detectionData, refetch: refetchDetection } = useApi<{ detection: unknown | null }>("/project/detection");
  const { data: skillsData, refetch: refetchSkills } = useApi<SkillsResponse>("/skills");
  const { data: promptPacksData, refetch: refetchPromptPacks } = useApi<PromptPacksResponse>("/prompt-packs");
  const [defaultService, setDefaultService] = useState("");
  const [defaultModel, setDefaultModel] = useState("");
  const [modelScope, setModelScope] = useState<string>("default");
  const services = useServiceStore((s) => s.services);
  const modelsByService = useServiceStore((s) => s.modelsByService);
  const fetchServices = useServiceStore((s) => s.fetchServices);
  const fetchBankModels = useServiceStore((s) => s.fetchBankModels);
  const fetchCustomModels = useServiceStore((s) => s.fetchCustomModels);
  const { data: projectMeta } = useApi<{ name?: string }>("/project");
  const projectName = projectMeta?.name ?? "project";
  const { data: servicesConfig } = useApi<{ services: Array<{ service: string; name?: string; baseUrl?: string; models?: string[] }> }>("/services/config");
  const { data: booksData } = useApi<{ books: Array<{ id: string; title: string }> }>("/books");
  const books = booksData?.books ?? [];
  const selectedBook = books.find((b) => b.id === modelScope) ?? null;
  const [bookOverrideRows, setBookOverrideRows] = useState<OverrideRow[]>([]);
  const [bookOverridesRaw, setBookOverridesRaw] = useState<Record<string, unknown>>({});

  const WORKER_DEFS = [
    { id: "writer", label: "Writer", desc: "본문 집필", group: "창작" },
    { id: "reviser", label: "Reviser", desc: "교정·리라이팅", group: "창작" },
    { id: "architect", label: "Architect", desc: "세계관·캐릭터·볼륨 설계", group: "기획" },
    { id: "planner", label: "Planner", desc: "챕터 의도·플랜", group: "기획" },
    { id: "auditor", label: "Auditor", desc: "연속성·품질 검수", group: "검수" },
    { id: "chapter-analyzer", label: "Analyzer", desc: "챕터 분석·지표", group: "검수" },
  ] as const;
  const buildGrouped = () => {
    const connected = services.filter((s) => s.connected);
    return connected.map((s) => {
      let models = modelsByService[s.service] ?? [];
      if (models.length === 0 && s.service.startsWith("custom")) {
        const cfg = servicesConfig?.services?.find((c) => `custom:${c.name}` === s.service);
        if (cfg?.models?.length) models = cfg.models.map((id) => ({ id, name: id } as any));
      }
      return { service: s.service, label: s.label, models };
    }).filter((g) => g.models.length > 0);
  };
  const [researchSearch, setResearchSearch] = useState<ResearchSearchDraft>({ ...DEFAULT_RESEARCH_SEARCH });
  const [overrideRows, setOverrideRows] = useState<OverrideRow[]>([]);
  const [notifyChannels, setNotifyChannels] = useState<NotifyChannelDraft[]>([]);
  const [det, setDet] = useState<DetectionDraft>({ ...DEFAULT_DETECTION });
  const [selectedPromptId, setSelectedPromptId] = useState<string | null>(null);
  const [promptDraft, setPromptDraft] = useState("");
  const [notice, setNotice] = useState<{ tone: NoticeTone; message: string } | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const skillFolderInputRef = useRef<HTMLInputElement>(null);
  const toolDetailsDefaultOpen = usePreferencesStore((s) => s.toolDetailsDefaultOpen);
  const setToolDetailsDefaultOpen = usePreferencesStore((s) => s.setToolDetailsDefaultOpen);
  const skills = skillsData?.skills ?? [];
  const promptGroups = groupPromptPacksForDisplay(promptPacksData ?? { packs: [], prompts: [] });
  const promptList = promptPacksData?.prompts ?? [];
  const selectedPrompt = promptList.find((prompt) => prompt.id === selectedPromptId) ?? null;
  const promptDirty = Boolean(selectedPrompt && promptDraft !== (selectedPrompt.content ?? ""));

  useEffect(() => {
    if (!overridesData) return;
    const raw = overridesData.overrides ?? {};
    const rows = WORKER_DEFS.map((w) => {
      const val = raw[w.id];
      if (val === undefined || val === null) return { agent: w.id, model: "", rest: {} };
      if (typeof val === "string") return { agent: w.id, model: val, rest: {} };
      const { model, ...rest } = (val ?? {}) as { model?: string };
      return { agent: w.id, model: model ?? "", rest };
    });
    // keep any extra agents not in WORKER_DEFS (e.g. radar) at end
    for (const [agent, val] of Object.entries(raw)) {
      if (WORKER_DEFS.some((w) => w.id === agent)) continue;
      if (typeof val === "string") rows.push({ agent, model: val });
      else {
        const { model, ...rest } = (val ?? {}) as { model?: string };
        rows.push({ agent, model: model ?? "", rest });
      }
    }
    setOverrideRows(rows);
  }, [overridesData]);

  useEffect(() => {
    if (!defaultModelData) return;
    setDefaultService(defaultModelData.service ?? "");
    setDefaultModel(defaultModelData.defaultModel ?? "");
  }, [defaultModelData]);

  // Load per-book overrides when a book is selected
  useEffect(() => {
    if (modelScope === "default" || !books.some((b) => b.id === modelScope)) return;
    let cancelled = false;
    void fetchJson<{ overrides: Record<string, unknown> }>(`/books/${encodeURIComponent(modelScope)}/model-overrides`)
      .then((data) => {
        if (cancelled) return;
        const raw = data.overrides ?? {};
        setBookOverridesRaw(raw);
        const rows = WORKER_DEFS.map((w) => {
          const val = raw[w.id];
          if (val === undefined || val === null) return { agent: w.id, model: "", rest: {} };
          if (typeof val === "string") return { agent: w.id, model: val, rest: {} };
          const { model, ...rest } = (val ?? {}) as { model?: string };
          return { agent: w.id, model: model ?? "", rest };
        });
        for (const [agent, val] of Object.entries(raw)) {
          if (WORKER_DEFS.some((w) => w.id === agent)) continue;
          if (typeof val === "string") rows.push({ agent, model: val });
          else {
            const { model, ...rest } = (val ?? {}) as { model?: string };
            rows.push({ agent, model: model ?? "", rest });
          }
        }
        setBookOverrideRows(rows);
      })
      .catch(() => {
        if (!cancelled) {
          setBookOverrideRows(WORKER_DEFS.map((w) => ({ agent: w.id, model: "", rest: {} })));
          setBookOverridesRaw({});
        }
      });
    return () => { cancelled = true; };
  }, [modelScope, books]);

  useEffect(() => {
    if (!researchSearchData) return;
    const raw = researchSearchData.researchSearch ?? {};
    setResearchSearch({
      ...DEFAULT_RESEARCH_SEARCH,
      ...raw,
      provider: raw.provider === "custom" ? "custom" : "tavily",
      baseUrl: raw.baseUrl ?? "",
      apiKey: raw.apiKey ?? "",
      apiKeyEnv: raw.apiKeyEnv ?? "TAVILY_API_KEY",
    });
  }, [researchSearchData]);

  useEffect(() => {
    if (!notifyData) return;
    setNotifyChannels((notifyData.channels ?? []).map(notifyDraftFromChannel));
  }, [notifyData]);

  useEffect(() => {
    if (!detectionData) return;
    setDet(detectionDraftFromConfig(detectionData.detection));
  }, [detectionData]);

  useEffect(() => {
    const prompts = promptPacksData?.prompts ?? [];
    if (prompts.length === 0) {
      setSelectedPromptId(null);
      setPromptDraft("");
      return;
    }
    const next = prompts.find((prompt) => prompt.id === selectedPromptId) ?? prompts[0];
    if (next.id !== selectedPromptId) setSelectedPromptId(next.id);
    setPromptDraft(next.content ?? "");
  }, [promptPacksData, selectedPromptId]);

  useEffect(() => { void fetchServices(); void fetchBankModels(); void fetchCustomModels(); }, [fetchServices, fetchBankModels, fetchCustomModels]);

  const runSave = async (key: string, work: () => Promise<void>, success: string) => {
    setSaving(key);
    setNotice(null);
    try {
      await work();
      setNotice({ tone: "success", message: success });
    } catch (e) {
      setNotice({ tone: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(null);
    }
  };

  const importSkillFolder = async (files: FileList | null) => {
    if (!files?.length) return;
    await runSave("skill-import", async () => {
      const serialized = await serializeSkillFolder(files);
      await postApi("/skills/import", { files: serialized });
      await refetchSkills();
    }, "Skill 폴더를 가져왔습니다");
  };

  const updateChannel = (index: number, patch: Partial<NotifyChannelDraft>) => {
    setNotifyChannels((prev) => prev.map((ch, i) => (i === index ? { ...ch, ...patch } : ch)));
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <button onClick={nav.toDashboard} className={c.link}>{t("bread.home")}</button>
        <span className="text-border">/</span>
        <span>{t("settings.title")}</span>
      </div>

      <div className="space-y-2">
        <h1 className="font-serif text-3xl flex items-center gap-3">
          <Settings2 size={28} className="text-primary" />
          {t("settings.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("settings.subtitle")}</p>
      </div>

      {notice && (
        <div
          className={`rounded-xl px-4 py-3 text-sm ${
            notice.tone === "error"
              ? "bg-destructive/10 text-destructive"
              : notice.tone === "info"
                ? "bg-secondary text-muted-foreground"
                : "bg-emerald-500/10 text-emerald-600"
          }`}
        >
          {notice.message}
        </div>
      )}

      {/* Chat UI preferences — applied immediately, persisted in this browser's localStorage */}
      <SettingsCard title={t("settings.chatUi")} description={t("settings.chatUiHint")} icon={<MessageSquare size={18} />}>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={toolDetailsDefaultOpen}
            onChange={(e) => setToolDetailsDefaultOpen(e.target.checked)}
          />
          {t("settings.toolDetailsDefaultOpen")}
        </label>
        <p className="text-xs text-muted-foreground">{t("settings.toolDetailsDefaultOpenHint")}</p>
      </SettingsCard>

      <SettingsCard
        title={isZh ? "Agent Skills" : "Agent Skills"}
        description={"표준 SKILL.md 전문 기능 패키지를 가져옵니다. Chat이 의도에 따라 자동으로 사용하거나, 입력창의 + 메뉴에서 강제로 켤 수 있습니다."}
        icon={<Bot size={18} />}
      >
        <div className="space-y-3">
          {skillsData?.diagnostics?.length ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              <div className="font-semibold">{"일부 외부 Skill을 불러오지 못했습니다"}</div>
              {skillsData.diagnostics.slice(0, 8).map((item, index) => (
                <div key={`${item.path ?? "skill"}-${index}`} className="mt-1 break-all">
                  {item.path ? `${item.path}: ` : ""}{item.message ?? ("형식이 잘못되었습니다")}
                </div>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-secondary/20 p-3">
            <div>
              <div className="text-sm font-semibold">{"외부 Skill 가져오기"}</div>
              <p className="mt-1 text-xs text-muted-foreground">
                {isZh
                  ? "AgentSkills / OpenClaw 호환: SKILL.md가 포함된 폴더 전체를 선택하면 정적 참고자료도 함께 가져옵니다. 스크립트는 자동 실행되지 않습니다."
                  : "AgentSkills / OpenClaw compatible: select a complete folder containing SKILL.md. Static references are imported; scripts are never auto-executed."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => skillFolderInputRef.current?.click()}
              disabled={saving === "skill-import"}
              className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-40"
            >
              <FolderUp size={16} />
              {saving === "skill-import"
                ? ("가져오는 중...")
                : ("Skill 폴더 선택")}
            </button>
            <input
              ref={skillFolderInputRef}
              type="file"
              multiple
              className="hidden"
              {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
              onChange={(event) => {
                void importSkillFolder(event.currentTarget.files);
                event.currentTarget.value = "";
              }}
            />
          </div>
          {skills.length === 0 ? (
            <p className="text-xs text-muted-foreground italic">{"아직 Skill이 없습니다."}</p>
          ) : (
            <div className="grid gap-2 md:grid-cols-2">
              {skills.map((skill) => (
                <div key={skill.id} className="rounded-xl border border-border/60 bg-secondary/20 p-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <div className="truncate text-sm font-semibold">{skill.name}</div>
                        <span className="rounded-full bg-background px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                          {skill.source ?? "skill"}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-muted-foreground/70">@{skill.id}</div>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">{skill.description || ("설명 없음")}</p>
                    </div>
                    {skill.editable ? (
                      <button
                        type="button"
                        onClick={() => runSave(`delete-skill:${skill.id}`, async () => {
                          await fetchJson(`/skills/${encodeURIComponent(skill.id)}`, { method: "DELETE" });
                          await refetchSkills();
                        }, "Skill이 삭제되었습니다")}
                        className="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
                        aria-label={`Delete ${skill.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </SettingsCard>

      <SettingsCard
        title={"프롬프트 팩"}
        description={"내장 프롬프트를 한 곳에서 확인하고 조정합니다. 수정은 프로젝트 오버라이드 파일로 저장되며 기본값은 바뀌지 않습니다."}
        icon={<FileText size={18} />}
      >
        <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <div className="rounded-xl border border-border/60 bg-secondary/20 p-3">
            {promptGroups.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">
                {"편집 가능한 프롬프트가 없습니다."}
              </p>
            ) : (
              <div className="space-y-4">
                {promptGroups.map((group) => (
                  <div key={group.id} className="space-y-2">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{group.title}</div>
                      {group.description ? (
                        <p className="mt-1 text-[11px] leading-4 text-muted-foreground/80">{group.description}</p>
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      {group.prompts.map((prompt) => (
                        <button
                          key={prompt.id}
                          type="button"
                          onClick={() => {
                            setSelectedPromptId(prompt.id);
                            setPromptDraft(prompt.content ?? "");
                          }}
                          className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                            selectedPromptId === prompt.id
                              ? "border-primary/50 bg-primary/10 text-primary"
                              : "border-border/50 bg-background/40 text-foreground hover:border-primary/30 hover:bg-primary/5"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold">{prompt.title}</span>
                            {prompt.overridden ? (
                              <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
                                {"수정됨"}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground/75">{prompt.id}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border/60 bg-secondary/20 p-3">
            {selectedPrompt ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-base font-bold">{selectedPrompt.title}</div>
                    <div className="mt-1 font-mono text-xs text-muted-foreground">{selectedPrompt.id}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {"현재 소스"}: {selectedPrompt.source}
                      {selectedPrompt.path ? ` · ${selectedPrompt.path}` : ""}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => runSave(`reset-prompt:${selectedPrompt.id}`, async () => {
                        await fetchJson(`/prompt-packs/${encodeURIComponent(selectedPrompt.id)}`, { method: "DELETE" });
                        await refetchPromptPacks();
                      }, "프롬프트를 기본값으로 되돌렸습니다")}
                      disabled={saving === `reset-prompt:${selectedPrompt.id}` || !selectedPrompt.overridden}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold ${c.btnSecondary} disabled:opacity-40`}
                    >
                      <RotateCcw size={14} />
                      {"기본값으로 되돌리기"}
                    </button>
                    <button
                      type="button"
                      onClick={() => runSave(`prompt:${selectedPrompt.id}`, async () => {
                        await putApi(`/prompt-packs/${encodeURIComponent(selectedPrompt.id)}`, { content: promptDraft });
                        await refetchPromptPacks();
                      }, "프롬프트가 저장되었습니다")}
                      disabled={saving === `prompt:${selectedPrompt.id}` || !promptDirty}
                      className={`rounded-lg px-4 py-2 text-sm font-bold ${c.btnPrimary} disabled:opacity-40`}
                    >
                      {saving === `prompt:${selectedPrompt.id}` ? t("config.saving") : t("config.save")}
                    </button>
                  </div>
                </div>

                <textarea
                  value={promptDraft}
                  onChange={(e) => setPromptDraft(e.target.value)}
                  rows={12}
                  spellCheck={false}
                  className={`${fieldClass} min-h-[260px] resize-y font-mono leading-6`}
                />

                <details className="rounded-xl border border-border/50 bg-background/50 p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-muted-foreground">
                    {"내장 기본값 보기"}
                  </summary>
                  <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-secondary/30 p-3 text-xs leading-5 text-muted-foreground">
                    {selectedPrompt.defaultContent ?? ""}
                  </pre>
                </details>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {"왼쪽에서 프롬프트를 선택해 편집하세요."}
              </p>
            )}
          </div>
        </div>
      </SettingsCard>

      {/* Model routing — per-agent model overrides (improved) */}
      <SettingsCard title={t("settings.modelOverrides")} description={t("settings.modelOverridesHint")} icon={<Bot size={18} />}>
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-secondary/20 p-3">
          <span className="text-xs font-semibold text-muted-foreground">범위</span>
          <select value={modelScope} onChange={(e) => setModelScope(e.target.value)} className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium">
            <option value="default">Default (모든 책 기본) — {projectName}</option>
            {books.map((b) => (
              <option key={b.id} value={b.id}>{b.title} ({b.id})</option>
            ))}
          </select>
          <span className="text-xs text-muted-foreground">{modelScope === "default" ? "Chat·미지정 에이전트가 쓰는 기본 모델 — 모든 책이 상속" : `${selectedBook?.title ?? modelScope} 전용 — 비우면 Default 상속`}</span>
        </div>

        {modelScope === "default" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-border/60 bg-secondary/20 p-3 space-y-3">
              <div>
                <div className="text-sm font-semibold">{t("settings.globalDefaultModel")} — 채팅·폴백 공용</div>
                <p className="mt-1 text-xs text-muted-foreground">{t("settings.globalDefaultModelHint")} · 새 책은 아래 Default 작업자 6명을 상속, 모델 펑크 시 여기로 폴백.</p>
              </div>
              {(() => {
                const grouped = buildGrouped();
                const currentGroupedValue = (() => {
                  if (!defaultModel) return "";
                  for (const g of grouped) if (g.models.some((m) => m.id === defaultModel)) return `${g.service}::${defaultModel}`;
                  return `custom::${defaultModel}`;
                })();
                return (
                  <div className="flex flex-col gap-2">
                    <label className="text-xs font-medium text-muted-foreground">채팅 기본 모델</label>
                    <select value={currentGroupedValue} onChange={(e) => {
                      const raw = e.target.value;
                      if (!raw) { setDefaultModel(""); setDefaultService(""); return; }
                      const [svc, ...rest] = raw.split("::");
                      const mdl = rest.join("::");
                      setDefaultService(svc === "custom" ? "" : svc);
                      setDefaultModel(mdl);
                    }} className={`${fieldClass} font-mono`}>
                      <option value="">모델을 선택하세요</option>
                      {grouped.map((g) => (
                        <optgroup key={g.service} label={g.label}>
                          {g.models.map((m) => (
                            <option key={`${g.service}::${m.id}`} value={`${g.service}::${m.id}`}>{m.id}{m.name && m.name !== m.id ? ` — ${m.name}` : ""}</option>
                          ))}
                        </optgroup>
                      ))}
                      {currentGroupedValue.startsWith("custom::") && <option value={currentGroupedValue}>{defaultModel} (직접 입력)</option>}
                    </select>
                    <div className="grid gap-2 md:grid-cols-[1fr_1.5fr]">
                      <input value={defaultService} onChange={(e) => setDefaultService(e.target.value)} placeholder={t("settings.serviceId")} className={`${fieldClass} font-mono text-xs`} />
                      <input value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)} placeholder={t("settings.modelId")} className={`${fieldClass} font-mono text-xs`} />
                    </div>
                    <p className="text-[11px] text-muted-foreground">드롭다운으로 고르면 서비스/모델이 자동 채워집니다. 직접 입력도 가능.</p>
                  </div>
                );
              })()}
              <div className="flex gap-2">
                <button onClick={() => runSave("default-model", async () => { await putApi("/project/default-model", { service: defaultService.trim() || undefined, defaultModel: defaultModel.trim() }); await refetchDefaultModel(); }, t("settings.saved"))} disabled={saving === "default-model" || !defaultModel.trim()} className={`rounded-lg px-4 py-2 text-sm font-bold ${c.btnPrimary} disabled:opacity-40`}>{saving === "default-model" ? t("config.saving") : t("config.save")}</button>
                <button onClick={nav.toServices} className={`rounded-lg px-4 py-2 text-sm font-bold ${c.btnSecondary}`}>{t("settings.openModelConfig")}</button>
              </div>
            </div>
            <div className="rounded-xl border border-border/60 bg-secondary/20 p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold">Default 작업자 6명 — 모든 책 기본값 (새 책·폴백용)</div>
                <span className="text-xs text-muted-foreground">비우면 채팅 기본으로 폴백</span>
              </div>
              <p className="text-xs text-muted-foreground">여기서 정하면 새 책 만들 때 이 6명 세팅이 그대로 들어가고, 책별에서 비운 작업자는 여기로 폴백됩니다.</p>
              {(() => {
                const grouped = buildGrouped();
                const findServiceForModel = (model: string) => { for (const g of grouped) if (g.models.some((m) => m.id === model)) return g.service; return null; };
                const groupedByGroup: Record<string, typeof WORKER_DEFS[number][]> = { "창작": [], "기획": [], "검수": [] };
                for (const w of WORKER_DEFS) groupedByGroup[w.group]?.push(w);
                return Object.entries(groupedByGroup).map(([groupName, workers]) => (
                  <div key={groupName} className="space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{groupName}</div>
                    <div className="space-y-2">
                      {workers.map((w) => {
                        const row = overrideRows.find((r) => r.agent === w.id);
                        const model = row?.model ?? "";
                        const currentVal = model ? (() => { const svc = findServiceForModel(model); return svc ? `${svc}::${model}` : `custom::${model}`; })() : "";
                        const inherited = !model;
                        return (
                          <div key={w.id} className="rounded-xl border border-border/60 bg-secondary/20 p-3 flex flex-col gap-2 md:flex-row md:items-center md:gap-3">
                            <div className="min-w-[150px] flex-1">
                              <div className="text-sm font-semibold">{w.label} <span className="font-mono text-xs text-muted-foreground">({w.id})</span></div>
                              <div className="text-xs text-muted-foreground">{w.desc}</div>
                              {inherited && defaultModel && <div className="mt-1 text-xs text-muted-foreground">→ 채팅 기본 폴백: <span className="font-mono">{defaultModel}</span></div>}
                            </div>
                            <div className="flex-1">
                              <select value={currentVal} onChange={(e) => {
                                const raw = e.target.value;
                                if (!raw) { setOverrideRows((prev) => prev.map((r) => r.agent === w.id ? { ...r, model: "" } : r)); return; }
                                const [svc, ...rest] = raw.split("::"); const mdl = rest.join("::");
                                const existing = overrideRows.find((r) => r.agent === w.id)?.rest ?? {};
                                const baseUrlMap: Record<string, string> = { "custom:Gemma4-8081": "http://192.168.55.42:8081/v1", "custom:Qwen38-8082": "http://192.168.55.42:8082/v1", "custom:Qwen38NF-8083": "http://192.168.55.42:8083/v1", "custom:Freellm-3001": "http://192.168.55.43:3001/v1" };
                                const apiKeyEnvMap: Record<string, string> = { "custom:Gemma4-8081": "INKOS_LLM_API_KEY", "custom:Qwen38-8082": "INKOS_LLM_API_KEY", "custom:Qwen38NF-8083": "INKOS_LLM_API_KEY", "custom:Freellm-3001": "FREELLM_API_KEY" };
                                const bankBaseUrlMap: Record<string, string> = { "openrouter": "https://openrouter.ai/api/v1", "kkaiapi": "https://api.kkaiapi.com/v1", "openai": "https://api.openai.com/v1", "anthropic": "https://api.anthropic.com" };
                                const bankProviderMap: Record<string, string> = { "openrouter": "openai", "kkaiapi": "openai", "openai": "openai", "anthropic": "anthropic" };
                                let nextRest: Record<string, unknown> = { ...existing };
                                if (svc.startsWith("custom")) {
                                  const baseUrl = baseUrlMap[svc] ?? (existing as any)?.baseUrl ?? "";
                                  nextRest = { ...existing, provider: "custom", ...(baseUrl ? { baseUrl } : {}), apiKeyEnv: (existing as any)?.apiKeyEnv ?? apiKeyEnvMap[svc] ?? "INKOS_LLM_API_KEY" };
                                  if (mdl.includes("qwen") && !(nextRest as any).thinkingBudget) (nextRest as any).thinkingBudget = 16384;
                                } else {
                                  const baseUrl = bankBaseUrlMap[svc] ?? (existing as any)?.baseUrl ?? "";
                                  const provider = bankProviderMap[svc] ?? "openai";
                                  nextRest = { ...existing, provider, ...(baseUrl ? { baseUrl } : {}) };
                                  if (!(mdl.includes("qwen") || mdl.toLowerCase().includes("think"))) delete (nextRest as any).thinkingBudget;
                                }
                                setOverrideRows((prev) => { const idx = prev.findIndex((r) => r.agent === w.id); if (idx >= 0) return prev.map((r, j) => j === idx ? { agent: w.id, model: mdl, rest: nextRest } : r); return [...prev, { agent: w.id, model: mdl, rest: nextRest }]; });
                              }} className={`${fieldClass} font-mono text-sm`}>
                                <option value="">채팅 기본으로 폴백</option>
                                {grouped.map((g) => (<optgroup key={g.service} label={g.label}>{g.models.map((m) => (<option key={`${g.service}::${m.id}`} value={`${g.service}::${m.id}`}>{m.id}</option>))}</optgroup>))}
                                {model && !grouped.some((g) => g.models.some((m) => m.id === model)) && <option value={`custom::${model}`}>{model} (현재값)</option>}
                              </select>
                            </div>
                            <div className="flex gap-1 shrink-0"><button onClick={() => setOverrideRows((prev) => prev.map((r) => r.agent === w.id ? { ...r, model: "" } : r))} className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-muted-foreground hover:bg-secondary">폴백</button></div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ));
              })()}
              <div className="flex gap-2 pt-2">
                <button onClick={() => runSave("overrides", async () => { const overrides: Record<string, unknown> = {}; for (const r of overrideRows) { const agent = r.agent.trim(); const model = r.model.trim(); if (!agent || !model) continue; overrides[agent] = r.rest && Object.keys(r.rest).length > 0 ? { ...r.rest, model } : model; } await putApi("/project/model-overrides", { overrides }); await refetchOverrides(); }, t("settings.saved"))} disabled={saving === "overrides"} className={`rounded-lg px-4 py-2 text-sm font-bold ${c.btnPrimary} disabled:opacity-40`}>{saving === "overrides" ? t("config.saving") : "Default 작업자 저장"}</button>
                <button onClick={nav.toServices} className={`rounded-lg px-4 py-2 text-sm font-bold ${c.btnSecondary}`}>{t("settings.openModelConfig")}</button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold">작업자별 모델 — {selectedBook?.title ?? modelScope} <span className="font-mono text-xs text-muted-foreground">({modelScope})</span></div>
              <span className="text-xs text-muted-foreground">비우면 Default 상속</span>
            </div>
            {selectedBook === null && <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700">책을 찾을 수 없습니다. Default를 고르거나 다른 책을 선택하세요.</div>}
            {(() => {
              const grouped = buildGrouped();
              // helper to find service for a model
              const findServiceForModel = (model: string) => {
                for (const g of grouped) if (g.models.some((m) => m.id === model)) return g.service;
                return null;
              };
              const groupedByGroup: Record<string, typeof WORKER_DEFS[number][]>= { "창작": [], "기획": [], "검수": [] };
              for (const w of WORKER_DEFS) groupedByGroup[w.group]?.push(w);
              return Object.entries(groupedByGroup).map(([groupName, workers]) => (
                <div key={groupName} className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{groupName}</div>
                  <div className="space-y-2">
                    {workers.map((w) => {
                      const row = bookOverrideRows.find((r) => r.agent === w.id);
                      const model = row?.model ?? "";
                      const currentVal = model ? (() => { const svc = findServiceForModel(model); return svc ? `${svc}::${model}` : `custom::${model}`; })() : "";
                      const inherited = !model;
                      const workspaceInherited = (() => {
                        const ws = overrideRows.find((r) => r.agent === w.id)?.model;
                        return ws || defaultModel || "";
                      })();
                      return (
                        <div key={w.id} className="rounded-xl border border-border/60 bg-secondary/20 p-3 flex flex-col gap-2 md:flex-row md:items-center md:gap-3">
                          <div className="min-w-[150px] flex-1">
                            <div className="text-sm font-semibold">{w.label} <span className="font-mono text-xs text-muted-foreground">({w.id})</span></div>
                            <div className="text-xs text-muted-foreground">{w.desc}</div>
                            {inherited && workspaceInherited && <div className="mt-1 text-xs text-muted-foreground">→ Default 상속: <span className="font-mono">{workspaceInherited}</span></div>}
                          </div>
                          <div className="flex-1">
                            <select value={currentVal} onChange={(e) => {
                              const raw = e.target.value;
                              if (!raw) {
                                setBookOverrideRows((prev) => prev.map((r) => r.agent === w.id ? { ...r, model: "" } : r));
                                return;
                              }
                              const [svc, ...rest] = raw.split("::");
                              const mdl = rest.join("::");
                              const existing = bookOverrideRows.find((r) => r.agent === w.id)?.rest ?? {};
                              const baseUrlMap: Record<string, string> = {
                                "custom:Gemma4-8081": "http://192.168.55.42:8081/v1",
                                "custom:Qwen38-8082": "http://192.168.55.42:8082/v1",
                                "custom:Qwen38NF-8083": "http://192.168.55.42:8083/v1", "custom:Freellm-3001": "http://192.168.55.43:3001/v1",
                              };
                              const apiKeyEnvMap: Record<string, string> = {
                                "custom:Gemma4-8081": "INKOS_LLM_API_KEY",
                                "custom:Qwen38-8082": "INKOS_LLM_API_KEY",
                                "custom:Qwen38NF-8083": "INKOS_LLM_API_KEY", "custom:Freellm-3001": "FREELLM_API_KEY",
                              };
                              let nextRest: Record<string, unknown> = { ...existing };
                              const bankBaseUrlMap: Record<string, string> = {
                                "openrouter": "https://openrouter.ai/api/v1",
                                "kkaiapi": "https://api.kkaiapi.com/v1",
                                "openai": "https://api.openai.com/v1",
                                "anthropic": "https://api.anthropic.com",
                              };
                              const bankProviderMap: Record<string, string> = {
                                "openrouter": "openai",
                                "kkaiapi": "openai",
                                "openai": "openai",
                                "anthropic": "anthropic",
                              };
                              if (svc.startsWith("custom")) {
                                const baseUrl = baseUrlMap[svc] ?? (existing as any)?.baseUrl ?? "";
                                nextRest = { ...existing, provider: "custom", ...(baseUrl ? { baseUrl } : {}), apiKeyEnv: (existing as any)?.apiKeyEnv ?? apiKeyEnvMap[svc] ?? "INKOS_LLM_API_KEY" };
                                if (mdl.includes("qwen") && !(nextRest as any).thinkingBudget) (nextRest as any).thinkingBudget = 16384;
                              } else {
                                const baseUrl = bankBaseUrlMap[svc] ?? (existing as any)?.baseUrl ?? "";
                                const provider = bankProviderMap[svc] ?? "openai";
                                nextRest = { ...existing, provider, ...(baseUrl ? { baseUrl } : {}) };
                                if (!(mdl.includes("qwen") || mdl.toLowerCase().includes("think"))) delete (nextRest as any).thinkingBudget;
                                // keep apiKeyEnv if previously set
                              }
                              setBookOverrideRows((prev) => {
                                const idx = prev.findIndex((r) => r.agent === w.id);
                                if (idx >= 0) return prev.map((r, j) => j === idx ? { agent: w.id, model: mdl, rest: nextRest } : r);
                                return [...prev, { agent: w.id, model: mdl, rest: nextRest }];
                              });
                            }} className={`${fieldClass} font-mono text-sm`}>
                              <option value="">Default 상속</option>
                              {grouped.map((g) => (
                                <optgroup key={g.service} label={g.label}>
                                  {g.models.map((m) => (
                                    <option key={`${g.service}::${m.id}`} value={`${g.service}::${m.id}`}>{m.id}</option>
                                  ))}
                                </optgroup>
                              ))}
                              {model && !grouped.some((g) => g.models.some((m) => m.id === model)) && <option value={`custom::${model}`}>{model} (현재값)</option>}
                            </select>
                          </div>
                          <div className="flex gap-1 shrink-0">
                            <button onClick={() => setBookOverrideRows((prev) => prev.map((r) => r.agent === w.id ? { ...r, model: "" } : r))} className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-muted-foreground hover:bg-secondary" title="Default 상속으로 되돌리기">상속</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ));
            })()}
            <div className="flex flex-wrap gap-2 pt-2">
              <button onClick={() => runSave(`book-overrides:${modelScope}`, async () => {
                const overrides: Record<string, unknown> = {};
                for (const r of bookOverrideRows) {
                  const agent = r.agent.trim();
                  const model = r.model.trim();
                  if (!agent || !model) continue;
                  overrides[agent] = r.rest && Object.keys(r.rest).length > 0 ? { ...r.rest, model } : model;
                }
                await putApi(`/books/${encodeURIComponent(modelScope)}/model-overrides`, { overrides });
                setBookOverridesRaw(overrides);
              }, t("settings.saved"))} disabled={saving === `book-overrides:${modelScope}` || !selectedBook} className={`rounded-lg px-4 py-2 text-sm font-bold ${c.btnPrimary} disabled:opacity-40`}>{saving === `book-overrides:${modelScope}` ? t("config.saving") : `${selectedBook?.title ?? modelScope} 저장`}</button>
              <button onClick={nav.toServices} className={`rounded-lg px-4 py-2 text-sm font-bold ${c.btnSecondary}`}>{t("settings.openModelConfig")}</button>
            </div>
            <details className="rounded-xl border border-border/50 bg-secondary/10 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-muted-foreground">고급 — 직접 입력 / 추가 작업자 ({selectedBook?.title ?? modelScope})</summary>
              <div className="mt-3 space-y-2">
                {bookOverrideRows.filter((r) => !WORKER_DEFS.some((w) => w.id === r.agent)).map((row, i) => {
                  const idx = bookOverrideRows.findIndex((r) => r.agent === row.agent);
                  return (
                    <div key={row.agent || `extra-${i}`} className="flex items-center gap-2">
                      <input value={row.agent} onChange={(e) => setBookOverrideRows((prev) => prev.map((r, j) => (j === idx ? { ...r, agent: e.target.value } : r)))} placeholder={t("settings.agentName")} className={`${fieldClass} flex-1`} />
                      <span className="text-muted-foreground">→</span>
                      <input value={row.model} onChange={(e) => setBookOverrideRows((prev) => prev.map((r, j) => (j === idx ? { ...r, model: e.target.value } : r)))} placeholder={t("settings.modelId")} className={`${fieldClass} flex-1 font-mono`} />
                      <button onClick={() => setBookOverrideRows((prev) => prev.filter((_, j) => j !== idx))} className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 size={15} /></button>
                    </div>
                  );
                })}
                <button onClick={() => setBookOverrideRows((prev) => [...prev, { agent: "", model: "" }])} className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium ${c.btnSecondary}`}><Plus size={14} /> {t("settings.addOverride")}</button>
              </div>
            </details>
          </div>
        )}
      </SettingsCard>

      <SettingsCard
        title={"웹 리서치 검색 서비스"}
        description={"research_web에 외부 검색 API를 설정합니다. 미설정 시 서버 환경변수 TAVILY_API_KEY를 대신 사용합니다."}
        icon={<Search size={18} />}
      >
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={researchSearch.enabled}
            onChange={(e) => setResearchSearch((prev) => ({ ...prev, enabled: e.target.checked }))}
          />
          {"프로젝트 수준 검색 설정 사용"}
        </label>
        <Collapse open={researchSearch.enabled}>
          <div className="grid gap-2 pt-1 md:grid-cols-2">
            <label className="space-y-1 text-xs text-muted-foreground">
              <span>{"검색 서비스"}</span>
              <select
                value={researchSearch.provider}
                onChange={(e) => setResearchSearch((prev) => ({ ...prev, provider: e.target.value === "custom" ? "custom" : "tavily" }))}
                className={fieldClass}
              >
                <option value="tavily">Tavily</option>
                <option value="custom">Custom / Tavily-compatible</option>
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              <span>{"API 키 환경변수 이름"}</span>
              <input
                value={researchSearch.apiKeyEnv}
                onChange={(e) => setResearchSearch((prev) => ({ ...prev, apiKeyEnv: e.target.value }))}
                placeholder="TAVILY_API_KEY"
                className={`${fieldClass} font-mono`}
              />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground md:col-span-2">
              <span>{"Base URL (선택, 커스텀 호환 엔드포인트)"}</span>
              <input
                value={researchSearch.baseUrl}
                onChange={(e) => setResearchSearch((prev) => ({ ...prev, baseUrl: e.target.value }))}
                placeholder="https://api.tavily.com/search"
                className={`${fieldClass} font-mono`}
              />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground md:col-span-2">
              <span>{"API 키 (선택; 비우면 환경변수 사용)"}</span>
              <input
                value={researchSearch.apiKey}
                onChange={(e) => setResearchSearch((prev) => ({ ...prev, apiKey: e.target.value }))}
                type="password"
                placeholder={"키를 바로 넣거나 환경변수 이름만 입력하세요"}
                className={`${fieldClass} font-mono`}
              />
            </label>
          </div>
        </Collapse>
        <button
          onClick={() => runSave("research-search", async () => {
            const next = {
              enabled: researchSearch.enabled,
              provider: researchSearch.provider,
              ...(researchSearch.baseUrl.trim() ? { baseUrl: researchSearch.baseUrl.trim() } : {}),
              ...(researchSearch.apiKey.trim() ? { apiKey: researchSearch.apiKey.trim() } : {}),
              ...(researchSearch.apiKeyEnv.trim() ? { apiKeyEnv: researchSearch.apiKeyEnv.trim() } : {}),
            };
            await putApi("/project/research-search", { researchSearch: next });
            await refetchResearchSearch();
          }, t("settings.saved"))}
          disabled={saving === "research-search"}
          className={`rounded-lg px-4 py-2 text-sm font-bold ${c.btnPrimary} disabled:opacity-40`}
        >
          {saving === "research-search" ? t("config.saving") : t("config.save")}
        </button>
      </SettingsCard>

      {/* Notification channels */}
      <SettingsCard title={t("settings.notify")} description={t("settings.notifyHint")} icon={<Bell size={18} />}>
        <div className="space-y-3">
          {notifyChannels.length === 0 && (
            <p className="text-xs text-muted-foreground italic">{t("settings.noChannels")}</p>
          )}
          {notifyChannels.map((ch, i) => (
            <div key={i} className="rounded-xl border border-border/60 bg-secondary/20 p-3 space-y-2">
              <div className="flex items-center gap-2">
                <select
                  value={ch.type}
                  onChange={(e) => updateChannel(i, { type: e.target.value as NotifyType })}
                  className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm outline-none"
                >
                  {NOTIFY_TYPES.map((nt) => <option key={nt.value} value={nt.value}>{nt.label}</option>)}
                </select>
                <div className="flex-1" />
                <button
                  onClick={() => setNotifyChannels((prev) => prev.filter((_, j) => j !== i))}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
                  aria-label="remove"
                >
                  <Trash2 size={15} />
                </button>
              </div>
              {ch.type === "telegram" && (
                <div className="grid grid-cols-2 gap-2">
                  <input value={ch.botToken ?? ""} onChange={(e) => updateChannel(i, { botToken: e.target.value })} placeholder="botToken" className={`${fieldClass} font-mono`} />
                  <input value={ch.chatId ?? ""} onChange={(e) => updateChannel(i, { chatId: e.target.value })} placeholder="chatId" className={`${fieldClass} font-mono`} />
                </div>
              )}
              {(ch.type === "feishu" || ch.type === "wechat-work") && (
                <input value={ch.webhookUrl ?? ""} onChange={(e) => updateChannel(i, { webhookUrl: e.target.value })} placeholder="webhookUrl" className={`${fieldClass} font-mono`} />
              )}
              {ch.type === "webhook" && (
                <div className="grid grid-cols-2 gap-2">
                  <input value={ch.url ?? ""} onChange={(e) => updateChannel(i, { url: e.target.value })} placeholder="url" className={`${fieldClass} font-mono`} />
                  <input value={ch.secret ?? ""} onChange={(e) => updateChannel(i, { secret: e.target.value })} placeholder="secret (선택)" className={`${fieldClass} font-mono`} />
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setNotifyChannels((prev) => [...prev, { type: "feishu" }])}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium ${c.btnSecondary}`}
          >
            <Plus size={14} /> {t("settings.addChannel")}
          </button>
          <button
            onClick={() => runSave("notify", async () => {
              await putApi("/project/notify", { channels: notifyChannels.map(buildNotifyChannel) });
              await refetchNotify();
            }, t("settings.saved"))}
            disabled={saving === "notify"}
            className={`rounded-lg px-4 py-2 text-sm font-bold ${c.btnPrimary} disabled:opacity-40`}
          >
            {saving === "notify" ? t("config.saving") : t("config.save")}
          </button>
        </div>
      </SettingsCard>

      {/* AIGC detection */}
      <SettingsCard title={t("settings.detection")} description={t("settings.detectionHint")} icon={<Radar size={18} />}>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={det.enabled} onChange={(e) => setDet((d) => ({ ...d, enabled: e.target.checked }))} />
          {t("settings.detectionEnable")}
        </label>
        <Collapse open={det.enabled}>
          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-muted-foreground space-y-1">
                <span>{t("settings.detectionProvider")}</span>
                <select value={det.provider} onChange={(e) => setDet((d) => ({ ...d, provider: e.target.value }))} className={fieldClass}>
                  <option value="custom">custom</option>
                  <option value="gptzero">gptzero</option>
                  <option value="originality">originality</option>
                </select>
              </label>
              <label className="text-xs text-muted-foreground space-y-1">
                <span>{t("settings.detectionApiKeyEnv")}</span>
                <input value={det.apiKeyEnv} onChange={(e) => setDet((d) => ({ ...d, apiKeyEnv: e.target.value }))} placeholder="DETECTOR_API_KEY" className={`${fieldClass} font-mono`} />
              </label>
            </div>
            <label className="text-xs text-muted-foreground space-y-1 block">
              <span>{t("settings.detectionApiUrl")}</span>
              <input value={det.apiUrl} onChange={(e) => setDet((d) => ({ ...d, apiUrl: e.target.value }))} placeholder="https://..." className={`${fieldClass} font-mono`} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-muted-foreground space-y-1">
                <span>{t("settings.detectionThreshold")} (0–1)</span>
                <input type="number" min={0} max={1} step={0.05} value={det.threshold} onChange={(e) => setDet((d) => ({ ...d, threshold: Number(e.target.value) }))} className={fieldClass} />
              </label>
              <label className="text-xs text-muted-foreground space-y-1">
                <span>{t("settings.detectionMaxRetries")} (1–10)</span>
                <input type="number" min={1} max={10} step={1} value={det.maxRetries} onChange={(e) => setDet((d) => ({ ...d, maxRetries: Number(e.target.value) }))} className={fieldClass} />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={det.autoRewrite} onChange={(e) => setDet((d) => ({ ...d, autoRewrite: e.target.checked }))} />
              {t("settings.detectionAutoRewrite")}
            </label>
          </div>
        </Collapse>
        <button
          onClick={() => runSave("detection", async () => {
            const payload = { detection: buildDetectionConfig(det) };
            await fetchJson("/project/detection", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
            await refetchDetection();
          }, t("settings.saved"))}
          disabled={saving === "detection"}
          className={`rounded-lg px-4 py-2 text-sm font-bold ${c.btnPrimary} disabled:opacity-40`}
        >
          {saving === "detection" ? t("config.saving") : t("config.save")}
        </button>
      </SettingsCard>
    </div>
  );
}
