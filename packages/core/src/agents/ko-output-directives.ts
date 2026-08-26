// Korean output directives for agents that produce owner-readable files.
// Injected when book.language === "ko".

export function koFoundationDirective(): string {
  return `위 지시사항과 무관하게 다음 규칙이 최우선 적용됩니다:

## 출력 언어: 한국어 (최우선 하드 제약)

- 이 책은 한국어 웹소설입니다. story_frame, volume_map, roles, book_rules, pending_hooks의 모든 서술 내용(주제, 갈등, 세계관, 캐릭터 설정, 복선 설명, 규칙 텍스트)을 반드시 자연스러운 한국어로 작성하세요.
- 기계가 파싱하는 구조 요소만 영어 유지:
  - === SECTION: ... === 마커 줄
  - ---ROLE--- / tier: / name: 필드 라벨
  - pending_hooks 표의 컬럼 헤더 (hook_id | start_chapter | type | status | ...)
  - enum 키워드 값: status(open/deferred), payoff_timing(immediate/near-term/mid-arc/slow-burn/endgame), core_hook(true/false)
  - 숫자
- 위를 제외한 모든 사람이 읽는 내용 = 한국어.`;
}

export function koAnalysisDirective(scope: string): string {
  return `## 출력 언어 (하드 제약)

- 상태 카드 항목, 위치명, 관계 묘사, 감정 상태, 요약 행, 캐릭터 매트릭스 등 사람이 읽는 모든 값을 분석한 장면과 동일한 자연스러운 한국어로 작성하세요.
- 기계 구조는 영어 유지: === TAG === 구분선, JSON 키, enum 값(status/payoff_timing), hook_id는 입력 그대로 복사.
- ${scope}`;
}
