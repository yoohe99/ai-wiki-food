// AI 글쓰기 기능을 위한 인터페이스 정의.
// 현재는 실제 AI 모델과 연결되어 있지 않으며,
// 추후 이 인터페이스를 구현하는 Provider를 연결하면 된다.

export type WritingType =
  | "introduction" // 서론
  | "literature-review" // 선행연구 검토
  | "methodology" // 연구 방법
  | "conclusion" // 결론
  | "summary"; // 요약

export interface AiWritingRequest {
  topic: string; // 연구 주제
  writingType: WritingType; // 작성할 글의 종류
  keyPoints: string; // 핵심 내용
}

export interface AiWritingResult {
  // AI 제공자가 설정되어 있어 실제로 호출을 시도할 수 있는 상태인지 여부.
  // false면 이번 요청에서 외부 AI API를 전혀 호출하지 않았다는 뜻이다.
  connected: boolean;
  // connected가 true일 때, 이번 요청이 실제로 초안 생성에 성공했는지 여부.
  // connected: true & success: false 는 "연결은 되어 있지만 이번 호출이 실패"한 경우
  // (네트워크 오류, API 키 오류, 사용량 한도 초과 등)를 의미한다.
  success: boolean;
  draft?: string;
  message: string;
}

export interface AiWritingProvider {
  generateDraft(request: AiWritingRequest): Promise<AiWritingResult>;
}
