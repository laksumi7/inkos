import { getAppLanguage } from "./app-language";

const KNOWN_RUNTIME_REPLACEMENTS: ReadonlyArray<{
  readonly pattern: RegExp;
  readonly replacement: string;
}> = [
  {
    pattern: /Latest chapter (\d+) is state-degraded\. Repair state or rewrite that chapter before continuing\./g,
    replacement: "최신 제 $1화가 state-degraded 상태입니다. 다음 챕터를 쓰기 전에 상태를 복구하거나 이 챕터를 재작성하세요.",
  },
  {
    pattern: /Chapter (\d+) is not state-degraded\./g,
    replacement: "제 $1화는 state-degraded 상태가 아니므로 상태 복구가 필요 없습니다.",
  },
  {
    pattern: /Only the latest state-degraded chapter can be repaired safely \(latest is (\d+)\)\./g,
    replacement: "상태 복구는 최신 state-degraded 챕터만 안전하게 가능합니다. 현재 최신 챕터는 제 $1화입니다.",
  },
  {
    pattern: /State repair still failed for chapter (\d+)\./g,
    replacement: "제 $1화 상태 복구가 계속 실패했습니다.",
  },
  {
    pattern: /Studio LLM API key not set\. Open Studio services and save an API key for the selected service\./g,
    replacement: "Studio 모델 API 키가 없습니다. 모델 설정에서 현재 서비스의 API 키를 저장하세요.",
  },
  {
    pattern: /INKOS_LLM_API_KEY not set\. Run 'inkos config set-global' or add it to project \.env file\./g,
    replacement: "INKOS_LLM_API_KEY가 없습니다. `inkos config set-global`을 실행하거나 프로젝트 .env에 추가하세요.",
  },
];

export function localizeKnownRuntimeMessage(message: string): string {
  // Runtime messages arrive in English; in English mode show them as-is.
  if (getAppLanguage() === "en") return message;
  let localized = message;
  for (const entry of KNOWN_RUNTIME_REPLACEMENTS) {
    localized = localized.replace(entry.pattern, entry.replacement);
  }
  return localized;
}
