import {
  callGemini,
  DEFAULT_GEMINI_MODEL,
  type GeminiRequestConfig,
} from "@/lib/ai/geminiClient";
import type {
  AiWritingProvider,
  AiWritingRequest,
  AiWritingResult,
  WritingType,
} from "@/lib/ai/types";

// 2026-10-20 기준 Gemini API 공식 문서(ai.google.dev)에서 확인한 모델/엔드포인트.
//
// 문제 조사 기록 (타임아웃 원인 분석):
// 1) 처음에는 공식 문서가 "권장"하는 Interactions API(POST /v1beta/interactions)를
//    사용했으나, 실제 키로 테스트한 결과 gemini-3.8-flash 조합에서 응답까지
//    약 140초가 걸려(기존 30초 타임아웃을 훨씬 초과) 타임아웃의 1차 원인으로 확인됨.
// 2) 더 널리 쓰이는 고전적 generateContent API로 바꿔도, 같은 모델(gemini-3.8-flash)에
//    실제 서론 생성 요청(시스템 지시문 + 실제 분량의 본문)을 보내면 여전히 30초
//    넘게 걸리거나 응답이 오지 않았다. 공식 오류 메시지에서도 "This model is
//    currently experiencing high demand"(일시적 과부하)를 확인함 — 즉 API 방식이
//    아니라 gemini-3.8-flash 모델 자체가 이 시점에 과부하 상태였던 것이 근본 원인.
// 3) 더 가벼운 모델 gemini-3.5-flash-lite로 동일한 실제 요청을 테스트하자
//    1.6초 만에 정상적인 한국어 초안을 반환함. 이에 따라 무료 등급이 제공되고
//    비용도 더 낮은 이 모델로 교체한다 — 타임아웃 값 자체는 그대로 30초를 유지한다
//    (응답이 1~2초면 충분하므로 늘릴 필요가 없다).
//
// 실제 호출(요청·인증·시간 제한·오류 분류)은 geminiClient.ts의 callGemini가 담당하고,
// 이 파일은 글쓰기용 프롬프트와 글쓰기 전용 설정만 가진다.
const WRITING_CONFIG: GeminiRequestConfig = {
  model: DEFAULT_GEMINI_MODEL,
  maxOutputTokens: 1200,
  timeoutMs: 30_000,
};

const WRITING_TYPE_GUIDE: Record<WritingType, string> = {
  introduction:
    "서론: 연구 배경과 문제의식, 연구의 필요성과 목적을 설명하는 문단을 작성하세요.",
  "literature-review":
    "선행연구 검토: 관련된 기존 연구 흐름을 정리하고, 본 연구가 그 흐름에서 어떤 지점에 위치하는지(차별점이나 연계성)를 설명하는 문단을 작성하세요.",
  methodology:
    "연구 방법: 연구 설계, 자료 수집 방법, 분석 방법을 설명하는 문단을 작성하세요.",
  conclusion:
    "결론: 연구 내용을 요약하고, 시사점과 한계, 향후 연구 방향을 제시하는 문단을 작성하세요.",
  summary: "요약: 핵심 내용을 간결하게 정리한 요약문을 작성하세요.",
};

function buildSystemInstruction(writingType: WritingType): string {
  return `당신은 대학원 연구자의 글쓰기를 돕는 한국어 학술 글쓰기 보조자입니다.

작성 원칙:
- 반드시 한국어로, 학술적이고 정중한 문체로 작성하세요.
- ${WRITING_TYPE_GUIDE[writingType]}
- 사용자가 입력한 "핵심 내용"에 있는 정보만 사실로 간주해 활용하세요.
- 사용자가 제공하지 않은 참고문헌, 저자명, 통계 수치, 인용, 연도 등을 절대로 지어내지 마세요.
  구체적인 출처나 수치가 필요한 부분은 실제 내용을 만들어내는 대신
  "[출처 확인 필요]" 또는 "[구체적 수치 입력 필요]"와 같이 표시하세요.
- 완성된 글만 출력하고, 별도의 인사말이나 설명은 덧붙이지 마세요.
- 분량은 3~6개 문단 내외로 작성하세요.`;
}

function buildUserInput(request: AiWritingRequest): string {
  return `연구 주제: ${request.topic}

핵심 내용:
${request.keyPoints}`;
}

/**
 * Google Gemini API를 사용해 실제로 초안을 생성하는 Provider.
 * API 키가 없으면 이 클래스 자체가 생성되지 않으므로(src/lib/ai/index.ts 참고),
 * 외부 호출은 키가 설정된 경우에만 일어난다. callGemini도 키가 없으면 호출하지 않는다.
 */
export class GeminiAiProvider implements AiWritingProvider {
  async generateDraft(request: AiWritingRequest): Promise<AiWritingResult> {
    const result = await callGemini(
      {
        systemInstruction: buildSystemInstruction(request.writingType),
        userText: buildUserInput(request),
      },
      WRITING_CONFIG
    );

    if (!result.ok) {
      return {
        // 키가 없어 호출하지 않은 경우만 "미연결", 나머지는 "연결됐지만 이번 호출 실패".
        connected: result.error !== "not-configured",
        success: false,
        message: result.message,
      };
    }

    return {
      connected: true,
      success: true,
      draft: result.text,
      message: "AI가 초안을 생성했습니다.",
    };
  }
}
