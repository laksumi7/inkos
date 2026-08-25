import { formatLengthCount, resolveLengthCountingMode } from "@actalk/inkos-core";

export type CliLanguage = "ko" | "en";

type WriteIssue = {
  readonly severity: string;
  readonly category: string;
  readonly description: string;
};

type WriteResultShape = {
  readonly chapterNumber: number;
  readonly title: string;
  readonly wordCount: number;
  readonly status: string;
  readonly revised: boolean;
  readonly issues: ReadonlyArray<WriteIssue>;
  readonly auditPassed?: boolean;
  readonly passedAudit?: boolean;
};

type ImportResultShape = {
  readonly importedCount: number;
  readonly totalWords: number;
  readonly nextChapter: number;
  readonly continueBookId: string;
};

function localize(language: CliLanguage, messages: { ko: string; en: string }): string {
  return language === "en" ? messages.en : messages.ko;
}

function normalizeCliLanguageTag(value: string | undefined): CliLanguage | undefined {
  if (!value) {
    return undefined;
  }

  const normalized = value.trim().toLowerCase();
  if (normalized.startsWith("en")) {
    return "en";
  }
  if (normalized.startsWith("ko")) {
    return "ko";
  }
  return undefined;
}

export function resolveCliLanguage(
  language?: string,
  env: NodeJS.ProcessEnv = process.env,
): CliLanguage {
  const explicit = normalizeCliLanguageTag(language);
  if (explicit) {
    return explicit;
  }

  const requested = normalizeCliLanguageTag(env.INKOS_LOCALE);
  if (requested) {
    return requested;
  }

  const detected = normalizeCliLanguageTag(env.LC_ALL ?? env.LC_MESSAGES ?? env.LANG);
  return detected ?? "ko";
}

export function formatBookCreateCreating(
  language: CliLanguage,
  title: string,
  genre: string,
  platform: string,
): string {
  return localize(language, {
    ko: `책 만드는 중: "${title}" (${genre} / ${platform})...`,
    en: `Creating book "${title}" (${genre} / ${platform})...`,
  });
}

export function formatBookCreateCreated(language: CliLanguage, bookId: string): string {
  return localize(language, {
    ko: `책 생성 완료: ${bookId}`,
    en: `Book created: ${bookId}`,
  });
}

export function formatBookCreateLocation(language: CliLanguage, bookId: string): string {
  return localize(language, {
    ko: `  위치: books/${bookId}/`,
    en: `  Location: books/${bookId}/`,
  });
}

export function formatBookCreateFoundationReady(language: CliLanguage): string {
  return localize(language, {
    ko: "  스토리 바이블, 아웃라인, 책 규칙이 생성되었습니다.",
    en: "  Story bible, outline, book rules generated.",
  });
}

export function formatBookCreateNextStep(language: CliLanguage, bookId: string): string {
  return localize(language, {
    ko: `다음 단계: inkos write next ${bookId}`,
    en: `Next: inkos write next ${bookId}`,
  });
}

export function formatWriteNextProgress(
  language: CliLanguage,
  current: number,
  total: number,
  bookId: string,
): string {
  return localize(language, {
    ko: `[${current}/${total}] "${bookId}" 장 집필 중...`,
    en: `[${current}/${total}] Writing chapter for "${bookId}"...`,
  });
}

export function formatWriteNextResultLines(
  language: CliLanguage,
  result: WriteResultShape,
): string[] {
  const auditPassed = result.auditPassed ?? result.passedAudit ?? false;
  const lengthLabel = formatLengthCount(result.wordCount, resolveLengthCountingMode(language));
  const lines = [
    localize(language, {
      ko: `  ${result.chapterNumber}장: ${result.title}`,
      en: `  Chapter ${result.chapterNumber}: ${result.title}`,
    }),
    localize(language, {
      ko: `  분량: ${lengthLabel}`,
      en: `  Length: ${lengthLabel}`,
    }),
    localize(language, {
      ko: `  감수: ${auditPassed ? "통과" : "재검토 필요"}`,
      en: `  Audit: ${auditPassed ? "PASSED" : "NEEDS REVIEW"}`,
    }),
  ];

  if (result.revised) {
    lines.push(localize(language, {
      ko: "  자동 수정: 실행됨 (치명적 문제 해결됨)",
      en: "  Auto-revised: YES (critical issues were fixed)",
    }));
  }

  lines.push(localize(language, {
    ko: `  상태: ${result.status}`,
    en: `  Status: ${result.status}`,
  }));

  if (result.issues.length > 0) {
    lines.push(localize(language, {
      ko: "  문제:",
      en: "  Issues:",
    }));
    for (const issue of result.issues) {
      lines.push(`    [${issue.severity}] ${issue.category}: ${issue.description}`);
    }
  }

  return lines;
}

export function formatWriteNextComplete(language: CliLanguage): string {
  return localize(language, {
    ko: "완료.",
    en: "Done.",
  });
}

export function formatAutoWriteStart(
  language: CliLanguage,
  bookId: string,
  startChapter: number,
  targetChapter: number,
): string {
  return localize(language, {
    ko: `[${bookId}] 자동 집필: ${startChapter}장부터 ${targetChapter}장까지 연속 작성 중...`,
    en: `Auto-writing "${bookId}": chapter ${startChapter} through chapter ${targetChapter}...`,
  });
}

export function formatAutoWriteAlreadyComplete(
  language: CliLanguage,
  bookId: string,
  writtenChapters: number,
  targetChapter: number,
): string {
  return localize(language, {
    ko: `[${bookId}] ${writtenChapters}장까지 작성됨 (목표 ${targetChapter}장). 계속할 필요 없습니다.`,
    en: `"${bookId}" already has ${writtenChapters} chapter(s) written (target: chapter ${targetChapter}). Nothing to do.`,
  });
}

export type NotifyCommandAction = "write-next" | "write-rewrite" | "revise" | "audit" | "auto";

const NOTIFY_ACTION_LABELS: Record<NotifyCommandAction, { ko: string; en: string }> = {
  "write-next": { ko: "집필", en: "Write" },
  "write-rewrite": { ko: "재작성", en: "Rewrite" },
  revise: { ko: "수정", en: "Revise" },
  audit: { ko: "감수", en: "Audit" },
  auto: { ko: "자동 연속 집필", en: "Auto-write" },
};

export function formatNotifyCommandTitle(
  language: CliLanguage,
  action: NotifyCommandAction,
  bookName: string | undefined,
  succeeded: boolean,
): string {
  const label = localize(language, NOTIFY_ACTION_LABELS[action]);
  const book = bookName === undefined
    ? ""
    : localize(language, { ko: `:${bookName}`, en: `: ${bookName}` });
  return succeeded
    ? localize(language, { ko: `✅ ${label} 완료${book}`, en: `✅ ${label} complete${book}` })
    : localize(language, { ko: `❌ ${label} 실패${book}`, en: `❌ ${label} failed${book}` });
}

export function formatNotifyBatchWriteBody(
  language: CliLanguage,
  chapters: ReadonlyArray<{
    readonly chapterNumber: number;
    readonly title: string;
    readonly wordCount: number;
    readonly auditPassed: boolean;
  }>,
): string {
  const first = chapters[0]!;
  const last = chapters[chapters.length - 1]!;
  const lines = [
    localize(language, {
      ko: `이번에 ${chapters.length}장 완료 (${first.chapterNumber}장 ~ ${last.chapterNumber}장)`,
      en: `${chapters.length} chapter(s) written (chapter ${first.chapterNumber} to ${last.chapterNumber})`,
    }),
    ...chapters.map((ch) => {
      const lengthLabel = formatLengthCount(ch.wordCount, resolveLengthCountingMode(language));
      return localize(language, {
        ko: `${ch.chapterNumber}장 ${ch.title} | ${lengthLabel} | ${ch.auditPassed ? "감수 통과" : "재검토 필요"}`,
        en: `Chapter ${ch.chapterNumber} ${ch.title} | ${lengthLabel} | ${ch.auditPassed ? "audit passed" : "needs review"}`,
      });
    }),
  ];
  return lines.join("\n");
}

export function formatNotifyAuditBody(
  language: CliLanguage,
  result: {
    readonly chapterNumber: number;
    readonly passed: boolean;
    readonly issueCount: number;
    readonly summary: string;
  },
): string {
  const head = localize(language, {
    ko: `${result.chapterNumber}장 감수 ${result.passed ? "통과" : "미통과"} (문제 ${result.issueCount}건)`,
    en: `Chapter ${result.chapterNumber} audit ${result.passed ? "passed" : "failed"} (${result.issueCount} issue(s))`,
  });
  return result.summary ? `${head}\n${result.summary}` : head;
}

export function formatNotifyReviseBody(
  language: CliLanguage,
  result: {
    readonly chapterNumber: number;
    readonly applied: boolean;
    readonly wordCount: number;
    readonly fixedCount: number;
    readonly skippedReason?: string;
  },
): string {
  if (!result.applied) {
    return localize(language, {
      ko: `${result.chapterNumber}장 원고 유지${result.skippedReason ? `: ${result.skippedReason}` : ""}`,
      en: `Chapter ${result.chapterNumber} kept original draft${result.skippedReason ? `: ${result.skippedReason}` : ""}`,
    });
  }
  const lengthLabel = formatLengthCount(result.wordCount, resolveLengthCountingMode(language));
  return localize(language, {
    ko: `${result.chapterNumber}장 수정 완료 | ${lengthLabel} | 문제 ${result.fixedCount}건 해결`,
    en: `Chapter ${result.chapterNumber} revised | ${lengthLabel} | ${result.fixedCount} issue(s) fixed`,
  });
}

export function formatNotifyFailureBody(language: CliLanguage, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  return localize(language, {
    ko: `오류: ${detail}`,
    en: `Error: ${detail}`,
  });
}

export function formatImportChaptersDiscovery(
  language: CliLanguage,
  chapterCount: number,
  bookId: string,
): string {
  return localize(language, {
    ko: `${chapterCount}개의 장을 발견했습니다. "${bookId}"(으)로 가져옵니다.`,
    en: `Found ${chapterCount} chapters to import into "${bookId}".`,
  });
}

export function formatImportChaptersResume(
  language: CliLanguage,
  resumeFrom: number,
): string {
  return localize(language, {
    ko: `${resumeFrom}장부터 이어서 가져옵니다.`,
    en: `Resuming from chapter ${resumeFrom}.`,
  });
}

export function formatImportChaptersComplete(
  language: CliLanguage,
  result: ImportResultShape,
): string[] {
  const lengthLabel = formatLengthCount(result.totalWords, resolveLengthCountingMode(language));
  return [
    localize(language, {
      ko: "가져오기 완료:",
      en: "Import complete:",
    }),
    localize(language, {
      ko: `  가져온 장: ${result.importedCount}`,
      en: `  Chapters imported: ${result.importedCount}`,
    }),
    localize(language, {
      ko: `  총 분량: ${lengthLabel}`,
      en: `  Total length: ${lengthLabel}`,
    }),
    localize(language, {
      ko: `  다음 장 번호: ${result.nextChapter}`,
      en: `  Next chapter number: ${result.nextChapter}`,
    }),
    "",
    localize(language, {
      ko: `"inkos write next ${result.continueBookId}"으로 계속 집필하세요.`,
      en: `Run "inkos write next ${result.continueBookId}" to continue writing.`,
    }),
  ];
}

export function formatImportCanonStart(
  language: CliLanguage,
  parentBookId: string,
  targetBookId: string,
): string {
  return localize(language, {
    ko: `"${parentBookId}"의 정전(캐논)을 "${targetBookId}"로 가져오는 중...`,
    en: `Importing canon from "${parentBookId}" into "${targetBookId}"...`,
  });
}

export function formatImportCanonComplete(language: CliLanguage): string[] {
  return [
    localize(language, {
      ko: "정전 가져오기 완료: story/parent_canon.md",
      en: "Canon imported: story/parent_canon.md",
    }),
    localize(language, {
      ko: "writer와 auditor가 외전 모드에서 이 파일을 자동 인식합니다.",
      en: "Writer and auditor will auto-detect this file for spinoff mode.",
    }),
  ];
}

export function formatListModelsEmpty(language: CliLanguage, service: string): string {
  return localize(language, {
    ko: `${service}: 사용 가능한 모델이 없습니다 (--api-key, --base-url 필요할 수 있음)`,
    en: `No models available for ${service} (you may need --api-key and --base-url)`,
  });
}

export function formatListModelsHeader(
  language: CliLanguage,
  service: string,
  count: number,
): string {
  return localize(language, {
    ko: `${service}: 모델 ${count}개`,
    en: `${service}: ${count} model(s)`,
  });
}

export function formatDoctorHintQuota(language: CliLanguage): string {
  return localize(language, {
    ko: "API Key가 올바른지, 모델을 사용할 수 있는지, 계정 잔액/쿼터가 충분한지 확인하세요.",
    en: "Check that the API key is valid, the model is available, and the account has enough balance or quota.",
  });
}

export function formatDoctorHintOpenAiProbeExhausted(language: CliLanguage): string {
  return localize(language, {
    ko: "chat/responses 및 스트리밍 조합을 자동으로 시도했습니다. 그래도 실패하면 모델명, baseUrl 경로, 또는 공급자 호환성 문제일 가능성이 높습니다.",
    en: "All chat/responses and stream on/off combinations were already probed; if it still fails, the problem is more likely the model name, the baseUrl path, or provider compatibility itself.",
  });
}

export function formatDoctorHintBaseUrl(language: CliLanguage): string {
  return localize(language, {
    ko: "baseUrl이 잘못되었을 수 있습니다. INKOS_LLM_BASE_URL에 전체 경로(예: /v1)가 포함되어 있는지 확인하세요.",
    en: "The baseUrl may be wrong. Check that INKOS_LLM_BASE_URL includes the full path (e.g. /v1).",
  });
}

export function formatDoctorHintStreamRequirement(language: CliLanguage): string {
  return localize(language, {
    ko: "공급자 문서에서 이 엔드포인트가 stream=true를 요구하는지, stream=false인지, 아예 stream을 지원하지 않는지 확인하세요.",
    en: "Check the provider docs to confirm whether the endpoint requires stream=true, stream=false, or does not support streaming at all.",
  });
}

export function formatDoctorHintModelName(language: CliLanguage): string {
  return localize(language, {
    ko: "모델 이름이 올바른지 확인하세요 (INKOS_LLM_MODEL)",
    en: "Check that the model name is correct (INKOS_LLM_MODEL).",
  });
}

export function formatDoctorHintInvalidApiKey(language: CliLanguage): string {
  return localize(language, {
    ko: "API Key가 유효하지 않습니다. INKOS_LLM_API_KEY를 확인하세요.",
    en: "The API key is invalid. Check INKOS_LLM_API_KEY.",
  });
}

// Fanfic errors are intentionally bilingual in a single string: they can surface
// through `--json` output or be rethrown before any book language is known.
export function formatFanficInvalidModeError(mode: string): string {
  return `Invalid fanfic mode: "${mode}". Valid modes: canon, au, ooc, cp(유효한 모드: canon, au, ooc, cp)`;
}

export function formatFanficSourceTooShortError(length: number): string {
  return `Source material too short (${length} chars); provide at least 100 chars`;
}

export function formatFanficCanonMissingError(): string {
  return "No fanfic canon found for this book. Create one with `inkos fanfic init`";
}

export function formatFanficSourceDirEmptyError(sourcePath: string): string {
  return `No .txt or .md files found in ${sourcePath}`;
}

export function formatChapterSyncNoChanges(language: CliLanguage, checked: number): string {
  return localize(language, {
    ko: `${checked}장 검증 완료. index.json 분량은 수정이 필요 없습니다.`,
    en: `Checked ${checked} chapter(s); index.json word counts already match the files.`,
  });
}

export function formatChapterSyncChange(
  language: CliLanguage,
  change: { number: number; title: string; previousWordCount: number; wordCount: number },
  countingMode: "ko_chars" | "en_words",
): string {
  const from = formatLengthCount(change.previousWordCount, countingMode);
  const to = formatLengthCount(change.wordCount, countingMode);
  return localize(language, {
    ko: `  ${change.number}장 ${change.title}: ${from} → ${to}`,
    en: `  Chapter ${change.number} ${change.title}: ${from} → ${to}`,
  });
}

export function formatChapterSyncSummary(language: CliLanguage, changed: number, checked: number): string {
  return localize(language, {
    ko: `${checked}장 검증 완료. ${changed}장의 index.json 분량을 수정했습니다.`,
    en: `Checked ${checked} chapter(s); corrected ${changed} index.json word count(s).`,
  });
}

export function formatChapterSyncMissingFiles(language: CliLanguage, numbers: ReadonlyArray<number>): string {
  return localize(language, {
    ko: `경고: index.json의 ${numbers.join(", ")}장에 해당하는 챕터 파일을 찾을 수 없어 건너뜁니다.`,
    en: `Warning: chapter(s) ${numbers.join(", ")} exist in index.json but have no chapter file on disk; skipped.`,
  });
}

export function formatChapterDeleteConfirm(
  language: CliLanguage,
  params: { bookTitle: string; bookId: string; number: number; title: string },
): string {
  return localize(language, {
    ko: `[${params.bookTitle}](${params.bookId})의 최신 장을 삭제합니다: ${params.number}장 ${params.title}.`
      + `장 파일은 chapters/.trash/로 이동되고, 인덱스와 스토리 상태는 ${params.number - 1}장으로 롤백됩니다. 삭제할까요? (y/N) `,
    en: `Delete the latest chapter of "${params.bookTitle}" (${params.bookId}): chapter ${params.number} ${params.title}? `
      + `The chapter file moves to chapters/.trash/ and the index and story state roll back to chapter ${params.number - 1}. (y/N) `,
  });
}

export function formatChapterDeleteCancelled(language: CliLanguage): string {
  return localize(language, {
    ko: "취소되었습니다.",
    en: "Cancelled.",
  });
}

export function formatChapterDeleteDone(
  language: CliLanguage,
  params: { number: number; title: string; trashedFiles: ReadonlyArray<string>; rolledBackTo: number },
): string {
  const trashNote = params.trashedFiles.length > 0
    ? params.trashedFiles.join(", ")
    : localize(language, { ko: "(장 파일이 이미 없음 — 이동하지 않음)", en: "(chapter file was already gone; nothing moved)" });
  return localize(language, {
    ko: `${params.number}장 ${params.title} 삭제됨: 장 파일은 ${trashNote}에 보관되며, 인덱스와 스토리 상태는 ${params.rolledBackTo}장으로 롤백되었습니다.`,
    en: `Deleted chapter ${params.number} ${params.title}: chapter file kept at ${trashNote}; index and story state rolled back to chapter ${params.rolledBackTo}.`,
  });
}

export function formatBookBackupCreated(language: CliLanguage, bookId: string, backupId: string): string {
  return localize(language, {
    ko: `${bookId} 백업 완료 → .inkos/backups/${bookId}/${backupId}/`,
    en: `Backed up ${bookId} → .inkos/backups/${bookId}/${backupId}/`,
  });
}

export function formatBookBackupListEmpty(language: CliLanguage, bookId: string): string {
  return localize(language, {
    ko: `${bookId}의 백업이 아직 없습니다. inkos book backup ${bookId}으로 생성하세요.`,
    en: `No backups for ${bookId} yet. Create one with: inkos book backup ${bookId}`,
  });
}

export function formatBookRestoreDone(
  language: CliLanguage,
  params: { bookId: string; backupId: string; preRestoreBackupId: string | null },
): string {
  const preNote = params.preRestoreBackupId
    ? localize(language, {
        ko: `복원 전 상태는 ${params.preRestoreBackupId}로 자동 백업되었습니다.`,
        en: `The pre-restore state was automatically backed up as ${params.preRestoreBackupId}.`,
      })
    : localize(language, {
        ko: "당시 책 디렉터리가 존재하지 않아 복원 전 백업을 만들지 않았습니다.",
        en: "The book directory did not exist, so no pre-restore backup was created.",
      });
  return localize(language, {
    ko: `${params.bookId}을(를) 백업 ${params.backupId}(으)로 복원했습니다.${preNote}`,
    en: `Restored ${params.bookId} to backup ${params.backupId}. ${preNote}`,
  });
}
