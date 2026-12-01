import { getGeminiEnv } from "@/lib/ai/env";

// Gemini API(generateContent) 공통 호출 모듈. AI 글쓰기·AI 분석 등 모든 기능이 이 함수로 호출한다.
// 요청 형식, 인증 헤더, 시간 제한, 응답 해석, 오류 분류를 한곳에서 관리하고,
// 기능마다 다른 값(최대 토큰·시간 제한 등)은 GeminiRequestConfig로 넘겨받는다.
//
// 서버 전용: API 키는 서버 환경변수(GEMINI_API_KEY)에서만 읽고, 요청 헤더 외에는
// 결과·오류 메시지·로그 어디에도 넣지 않는다.
//
// 2026-10-20 기준 Gemini API 공식 문서(ai.google.dev)에서 확인한 모델/엔드포인트.
// 모델 선택 경위(gemini-3.8-flash 과부하로 타임아웃 → gemini-3.5-flash-lite로 교체)는
// README의 "AI 글쓰기 설정 방법"과 geminiProvider.ts 주석을 참고.
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

/**
 * 기능별 호출 설정. 글쓰기는 geminiProvider.ts의 WRITING_CONFIG를 쓰고,
 * AI 분석 등 새 기능은 자기 설정 객체를 만들어 넘기면 된다(기존 설정에 영향 없음).
 * 선택 항목은 값을 줄 때만 요청에 포함된다.
 */
export interface GeminiRequestConfig {
  maxOutputTokens: number;
  timeoutMs: number;
  model?: string; // 없으면 DEFAULT_GEMINI_MODEL
  temperature?: number;
  responseMimeType?: "text/plain" | "application/json";
}

export interface GeminiPrompt {
  systemInstruction: string;
  userText: string;
}

// not-configured: 키가 없어 외부 호출을 하지 않음 / 나머지: 호출을 시도했으나 실패
export type GeminiErrorKind =
  | "not-configured"
  | "http"
  | "blocked"
  | "empty-response"
  | "timeout"
  | "network";

export type GeminiCallResult =
  | { ok: true; text: string }
  | { ok: false; error: GeminiErrorKind; message: string; status?: number };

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

export function geminiEndpoint(model = DEFAULT_GEMINI_MODEL): string {
  return `${API_BASE_URL}/${model}:generateContent`;
}

/** generateContent 요청 본문. 테스트에서 형식을 확인할 수 있도록 따로 내보낸다. */
export function buildGeminiRequestBody(
  prompt: GeminiPrompt,
  config: GeminiRequestConfig
) {
  return {
    contents: [{ role: "user", parts: [{ text: prompt.userText }] }],
    systemInstruction: {
      parts: [{ text: prompt.systemInstruction }],
    },
    generationConfig: {
      maxOutputTokens: config.maxOutputTokens,
      ...(config.temperature !== undefined && {
        temperature: config.temperature,
      }),
      ...(config.responseMimeType !== undefined && {
        responseMimeType: config.responseMimeType,
      }),
    },
  };
}

function extractText(data: GeminiGenerateContentResponse): string {
  const candidates = data.candidates ?? [];
  return candidates
    .flatMap((candidate) => candidate.content?.parts ?? [])
    .map((part) => part.text ?? "")
    .join("\n")
    .trim();
}

// Gemini API 오류 가이드(ai.google.dev/gemini-api/docs/troubleshooting) 기준 분류.
export function classifyErrorStatus(status: number): string {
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

/**
 * Gemini에 한 번 요청하고 결과 텍스트 또는 분류된 오류를 돌려준다. 예외를 던지지 않는다.
 * API 키가 없으면 외부로 아무 요청도 보내지 않고 not-configured를 돌려준다.
 */
export async function callGemini(
  prompt: GeminiPrompt,
  config: GeminiRequestConfig
): Promise<GeminiCallResult> {
  if (typeof window !== "undefined") {
    // 브라우저에서 호출되면 키가 노출될 수 있으므로 아예 막는다.
    throw new Error("callGemini는 서버에서만 사용할 수 있습니다.");
  }

  const env = getGeminiEnv();
  if (!env) {
    return {
      ok: false,
      error: "not-configured",
      message: "GEMINI_API_KEY가 설정되어 있지 않습니다.",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const res = await fetch(geminiEndpoint(config.model), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": env.apiKey,
      },
      body: JSON.stringify(buildGeminiRequestBody(prompt, config)),
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        error: "http",
        status: res.status,
        message: classifyErrorStatus(res.status),
      };
    }

    const data = (await res.json()) as GeminiGenerateContentResponse;

    if (data.promptFeedback?.blockReason) {
      return {
        ok: false,
        error: "blocked",
        message: `AI가 안전상의 이유로 응답을 생성하지 않았습니다 (사유: ${data.promptFeedback.blockReason}). 입력 내용을 수정해 다시 시도하세요.`,
      };
    }

    const text = extractText(data);

    if (!text) {
      return {
        ok: false,
        error: "empty-response",
        message: "AI 응답에서 본문을 찾지 못했습니다. 다시 시도해주세요.",
      };
    }

    return { ok: true, text };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return {
        ok: false,
        error: "timeout",
        message:
          "AI 응답 시간이 너무 오래 걸려 요청을 중단했습니다. 잠시 후 다시 시도하세요.",
      };
    }
    return {
      ok: false,
      error: "network",
      message: `AI 서비스에 연결하지 못했습니다: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  } finally {
    clearTimeout(timeout);
  }
}
