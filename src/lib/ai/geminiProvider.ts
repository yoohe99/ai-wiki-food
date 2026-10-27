import { getGeminiEnv } from "@/lib/ai/env";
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
const MODEL = "gemini-3.5-flash-lite";
const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const MAX_OUTPUT_TOKENS = 1200;
const REQUEST_TIMEOUT_MS = 30_000;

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

interface GeminiPart {
  text?: string;
}

interface GeminiCandidate {
  content?: { parts?: GeminiPart[] };
}

interface GeminiGenerateContentResponse {
  candidates?: GeminiCandidate[];
  promptFeedback?: { blockReason?: string };
}

function extractText(data: GeminiGenerateContentResponse): string {
  const candidates = data.candidates ?? [];
  return candidates
    .flatMap((candidate) => candidate.content?.parts ?? [])
    .map((part) => part.text ?? "")
    .join("\n")
    .trim();
}

/**
 * Google Gemini API(generateContent)를 사용해 실제로 초안을 생성하는 Provider.
 * API 키가 없으면 이 클래스 자체가 생성되지 않으므로(src/lib/ai/index.ts 참고),
 * 이 안의 fetch 호출은 키가 설정된 경우에만 실행된다.
 */
export class GeminiAiProvider implements AiWritingProvider {
  async generateDraft(request: AiWritingRequest): Promise<AiWritingResult> {
    const env = getGeminiEnv();
    if (!env) {
      // 이 분기는 정상적으로는 도달하지 않는다(getAiWritingProvider가 먼저 걸러냄).
      // 방어적으로 한 번 더 막아, 키가 없는 상태에서는 절대 호출하지 않는다.
      return {
        connected: false,
        success: false,
        message: "GEMINI_API_KEY가 설정되어 있지 않습니다.",
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": env.apiKey,
        },
        body: JSON.stringify({
          contents: [
            { role: "user", parts: [{ text: buildUserInput(request) }] },
          ],
          systemInstruction: {
            parts: [{ text: buildSystemInstruction(request.writingType) }],
          },
          generationConfig: {
            maxOutputTokens: MAX_OUTPUT_TOKENS,
          },
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        return {
          connected: true,
          success: false,
          message: classifyErrorStatus(res.status),
        };
      }

      const data = (await res.json()) as GeminiGenerateContentResponse;

      if (data.promptFeedback?.blockReason) {
        return {
          connected: true,
          success: false,
          message: `AI가 안전상의 이유로 응답을 생성하지 않았습니다 (사유: ${data.promptFeedback.blockReason}). 입력 내용을 수정해 다시 시도하세요.`,
        };
      }

      const draft = extractText(data);

      if (!draft) {
        return {
          connected: true,
          success: false,
          message: "AI 응답에서 본문을 찾지 못했습니다. 다시 시도해주세요.",
        };
      }

      return {
        connected: true,
        success: true,
        draft,
        message: "AI가 초안을 생성했습니다.",
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return {
          connected: true,
          success: false,
          message:
            "AI 응답 시간이 너무 오래 걸려 요청을 중단했습니다. 잠시 후 다시 시도하세요.",
        };
      }
      return {
        connected: true,
        success: false,
        message: `AI 서비스에 연결하지 못했습니다: ${
          err instanceof Error ? err.message : String(err)
        }`,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

// Gemini API 오류 가이드(ai.google.dev/gemini-api/docs/troubleshooting) 기준 분류.
function classifyErrorStatus(status: number): string {
  if (status === 400 || status === 403) {
    return "API 키가 유효하지 않습니다. 서버의 GEMINI_API_KEY 값을 확인하세요.";
  }
  if (status === 402) {
    return "결제/크레딧 관련 문제로 요청이 거부되었습니다. Google AI Studio의 결제 상태를 확인하세요.";
  }
  if (status === 429) {
    return "요청이 많아 사용량 한도(무료 등급 한도 포함)를 초과했습니다. 잠시 후 다시 시도하세요.";
  }
  if (status === 408 || status === 503 || status >= 500) {
    return "AI 서비스에 일시적인 문제가 발생했습니다. 잠시 후 다시 시도하세요.";
  }
  return `AI 요청이 거부되었습니다 (상태 코드 ${status}).`;
}
