import { useEffect, useState } from "react";
import { fetchJson } from "../hooks/use-api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Clock, History, ChevronDown, ChevronUp, FileText, Cpu, Search, Wrench, Save, Layers } from "lucide-react";

export interface TimelineEntry {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  readonly status: "completed" | "warning" | "failed" | "info";
  readonly timestamp: string;
  readonly summary: string;
  readonly details?: Record<string, unknown>;
}

interface ChapterTimelineProps {
  readonly bookId: string;
  readonly chapterNumber: number;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

function statusDot(status: string): string {
  switch (status) {
    case "completed": return "bg-emerald-500";
    case "failed": return "bg-destructive";
    case "warning": return "bg-amber-500";
    default: return "bg-muted-foreground/40";
  }
}

function statusBadge(status: string): string {
  switch (status) {
    case "completed": return "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";
    case "failed": return "bg-destructive/10 text-destructive border-destructive/20";
    case "warning": return "bg-amber-500/10 text-amber-600 border-amber-500/20";
    default: return "bg-muted text-muted-foreground border-border";
  }
}

function typeIcon(type: string): React.ReactNode {
  switch (type) {
    case "plan": return <FileText size={13} />;
    case "draft": return <Cpu size={13} />;
    case "audit": return <Search size={13} />;
    case "revise": return <Wrench size={13} />;
    case "persist": return <Save size={13} />;
    case "version": return <Layers size={13} />;
    default: return <History size={13} />;
  }
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString();
  } catch { return iso; }
}

function DetailBlock({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border/50 bg-muted/20 px-3 py-2.5 text-xs leading-5">
      {title && <div className="mb-1.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">{title}</div>}
      <div className="whitespace-pre-wrap break-words text-foreground/90">{children}</div>
    </div>
  );
}

function AuditDetails({ details }: { details: Record<string, unknown> }) {
  const issues = (details["issues"] as Array<{ severity: string; description: string; raw?: string }> | undefined) ?? [];
  const passed = details["passed"] as boolean | undefined;
  const lengthWarnings = details["lengthWarnings"] as string[] | undefined;
  if (issues.length === 0 && (!lengthWarnings || lengthWarnings.length===0)) {
    return <div className="text-xs text-muted-foreground">{passed ? "이슈 없음 — 깔끔하게 통과" : "이슈 없음"}</div>;
  }
  return (
    <div className="space-y-2">
      {issues.map((iss, i) => (
        <div key={i} className={`rounded-lg border px-2.5 py-2 text-xs leading-5 ${
          iss.severity === "critical" || iss.severity === "failed" ? "border-destructive/20 bg-destructive/5" :
          iss.severity === "warning" ? "border-amber-500/20 bg-amber-500/5" :
          "border-border/40 bg-background/60"
        }`}>
          <span className={`inline-flex items-center rounded-full border px-1.5 py-0 text-[10px] font-bold mr-1.5 ${statusBadge(iss.severity==="critical"||iss.severity==="failed"?"failed": iss.severity)}`}>
            {iss.severity}
          </span>
          <span className="text-foreground/90">{iss.description}</span>
        </div>
      ))}
      {lengthWarnings && lengthWarnings.length>0 && (
        <div className="text-xs text-amber-600">
          길이 경고: {lengthWarnings.join(" · ")}
        </div>
      )}
    </div>
  );
}

function DraftDetails({ details }: { details: Record<string, unknown> }) {
  const model = details["model"] as string | Record<string, unknown> | null | undefined;
  const provider = details["provider"] as string | null | undefined;
  const service = details["service"] as string | null | undefined;
  const writerCount = details["writerCount"] as number | null | undefined;
  const finalCount = details["finalCount"] as number | null | undefined;
  const lengthTelemetry = details["lengthTelemetry"] as Record<string, unknown> | undefined;
  const tokenUsage = details["tokenUsage"] as Record<string, unknown> | undefined;
  const context = details["context"] as { selectedSources?: unknown; tokenBudget?: unknown; retrieval?: unknown } | null | undefined;
  const modelLabel = typeof model === "string" ? model : (model as Record<string, unknown> | null)?.["writerModel"] as string | undefined ?? (model as Record<string, unknown> | null)?.["model"] as string | undefined ?? "-";
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2 text-xs">
        <DetailBlock title="모델">
          {String(modelLabel)} {provider ? `· ${provider}` : ""} {service ? `(${service})` : ""}
        </DetailBlock>
        <DetailBlock title="글자수">
          초안 {writerCount?.toLocaleString() ?? "-"}자 → 최종 {finalCount?.toLocaleString() ?? "-"}자
        </DetailBlock>
      </div>
      {lengthTelemetry && (
        <DetailBlock title="길이 스펙">
          <span className="font-mono text-xs">
            target {(lengthTelemetry["target"] as number)?.toLocaleString()} · hard {(lengthTelemetry["hardMin"] as number)?.toLocaleString()}–{(lengthTelemetry["hardMax"] as number)?.toLocaleString()} · mode {String(lengthTelemetry["countingMode"] ?? "")} · repair {String((lengthTelemetry as Record<string, unknown>)["repairApplied"] ?? false)}
          </span>
        </DetailBlock>
      )}
      {tokenUsage && (
        <DetailBlock title="토큰">
          prompt {(tokenUsage["promptTokens"] as number)?.toLocaleString()} · completion {(tokenUsage["completionTokens"] as number)?.toLocaleString()} · total {(tokenUsage["totalTokens"] as number)?.toLocaleString()}
        </DetailBlock>
      )}
      {context?.selectedSources && Array.isArray(context.selectedSources) && (
        <DetailBlock title="참고 소스(상위)">
          {(context.selectedSources as string[]).slice(0,12).join("\n")}
          {(context.selectedSources as string[]).length > 12 ? `\n... +${(context.selectedSources as string[]).length - 12} more` : ""}
        </DetailBlock>
      )}
      {context?.tokenBudget && (
        <DetailBlock title="토큰 예산">
          {JSON.stringify(context.tokenBudget, null, 2)}
        </DetailBlock>
      )}
    </div>
  );
}

function PlanDetails({ details }: { details: Record<string, unknown> }) {
  const plan = details["plan"] as string | undefined;
  const intent = details["intent"] as string | null | undefined;
  // plan is markdown; show first ~2000 chars with clamp
  return (
    <div className="space-y-2.5">
      {plan && (
        <DetailBlock title="기획서(plan.md)">
          <div className="max-h-72 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 bg-background/60 rounded-md p-2 border border-border/30">
            {plan.slice(0, 6000)}
          </div>
        </DetailBlock>
      )}
      {intent && (
        <DetailBlock title="의도(intent.md)">
          <div className="max-h-48 overflow-auto whitespace-pre-wrap text-xs leading-5">
            {intent.slice(0, 4000)}
          </div>
        </DetailBlock>
      )}
    </div>
  );
}

export function ChapterTimeline({ bookId, chapterNumber, open, onOpenChange }: ChapterTimelineProps) {
  const [entries, setEntries] = useState<ReadonlyArray<TimelineEntry>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    setExpandedId(null);
    fetchJson<{ timeline: ReadonlyArray<TimelineEntry> }>(`/books/${bookId}/chapters/${chapterNumber}/timeline`)
      .then((data) => setEntries(data.timeline ?? []))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, [open, bookId, chapterNumber]);

  // auto-expand first item when loaded
  useEffect(() => {
    if (entries.length>0 && !expandedId) {
      // keep collapsed by default; user clicks to expand. Do nothing.
    }
  }, [entries, expandedId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[620px] max-h-[86vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/40 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <History size={16} className="text-primary" />
            {chapterNumber}화 생성 로그
            <span className="ml-1 text-xs font-normal text-muted-foreground">· {bookId}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            기획 → 초안 → 심사 → 수정 → 저장까지 액션 위주로 정리했습니다. 항목을 누르면 상세가 열립니다.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-0">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-sm text-muted-foreground gap-2">
              <span className="w-4 h-4 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
              불러오는 중…
            </div>
          ) : error ? (
            <div className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-3 text-sm text-destructive">로드 실패: {error}</div>
          ) : entries.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              <div className="mx-auto w-10 h-10 rounded-full bg-muted/30 flex items-center justify-center mb-3">
                <History size={18} className="text-muted-foreground/50" />
              </div>
              아직 로그가 없습니다.<br />
              <span className="text-xs">이 챕터는 import되었거나, 구버전에서 생성되어 타임라인 파일이 없습니다.</span>
            </div>
          ) : (
            <ol className="relative border-l border-border/40 ml-2 pl-6 space-y-3">
              {entries.map((e) => {
                const isExpanded = expandedId === e.id;
                return (
                  <li key={e.id} className="relative">
                    <span className={`absolute -left-[29px] top-3 w-3 h-3 rounded-full border-2 border-background ${statusDot(e.status)}`} />
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : e.id)}
                      className={`w-full text-left rounded-xl border px-3 py-2.5 transition-all ${
                        isExpanded ? "border-primary/30 bg-primary/[0.04] shadow-sm" : "border-border/40 bg-card hover:border-primary/20 hover:bg-primary/[0.02]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-foreground">
                              <span className="text-muted-foreground">{typeIcon(e.type)}</span>
                              {e.label}
                            </span>
                            <span className={`inline-flex items-center rounded-full border px-1.5 py-0 text-[10px] font-bold ${statusBadge(e.status)}`}>
                              {e.status}
                            </span>
                            <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                              <Clock size={10} /> {formatTime(e.timestamp)}
                            </span>
                          </div>
                          <div className="mt-1 text-xs leading-5 text-muted-foreground line-clamp-2">
                            {e.summary}
                          </div>
                        </div>
                        <span className="shrink-0 mt-1 text-muted-foreground">
                          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </span>
                      </div>
                      {isExpanded && e.details && (
                        <div className="mt-3 pt-3 border-t border-border/30 space-y-2.5" onClick={(ev)=>ev.stopPropagation()}>
                          {e.type === "plan" && <PlanDetails details={e.details as Record<string, unknown>} />}
                          {e.type === "draft" && <DraftDetails details={e.details as Record<string, unknown>} />}
                          {e.type === "audit" && <AuditDetails details={e.details as Record<string, unknown>} />}
                          {e.type === "revise" && (
                            <DetailBlock title="리페어">
                              {JSON.stringify(e.details, null, 2)}
                            </DetailBlock>
                          )}
                          {e.type === "persist" && (
                            <DetailBlock title="저장 정보">
                              {JSON.stringify(e.details, null, 2)}
                            </DetailBlock>
                          )}
                          {e.type === "version" && (
                            <DetailBlock title="버전 상세">
                              source: {String((e.details as Record<string, unknown>)["source"])} · {Number((e.details as Record<string, unknown>)["characterCount"]).toLocaleString()}자
                              {"\n"}id: {String((e.details as Record<string, unknown>)["versionId"])}
                            </DetailBlock>
                          )}
                          {/* fallback for unknown types */}
                          {!["plan","draft","audit","revise","persist","version"].includes(e.type) && (
                            <DetailBlock>
                              {JSON.stringify(e.details, null, 2)}
                            </DetailBlock>
                          )}
                        </div>
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className="shrink-0 px-5 py-3 border-t border-border/40 bg-muted/20 text-[11px] text-muted-foreground flex items-center justify-between">
          <span>팝업 바깥을 누르면 닫힙니다</span>
          <span>{entries.length} actions</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
