import { GeminiAiProvider } from "@/lib/ai/geminiProvider";
import { getGeminiEnv } from "@/lib/ai/env";
import { NotConnectedAiProvider } from "@/lib/ai/notConnectedProvider";
import type { AiWritingProvider } from "@/lib/ai/types";

export type {
  AiWritingProvider,
  AiWritingRequest,
  AiWritingResult,
  WritingType,
} from "@/lib/ai/types";

let provider: AiWritingProvider | undefined;

/**
 * AI 글쓰기 Provider를 가져온다.
 * 서버에 GEMINI_API_KEY가 설정되어 있으면 실제 Gemini Provider를,
 * 없으면 가짜 결과를 만들지 않는 NotConnectedAiProvider를 사용한다.
 * 키가 없는 상태에서는 GeminiAiProvider 자체가 생성되지 않으므로
 * 외부 API가 호출될 여지가 없다.
 */
export function getAiWritingProvider(): AiWritingProvider {
  if (!provider) {
    provider = getGeminiEnv()
      ? new GeminiAiProvider()
      : new NotConnectedAiProvider();
  }
  return provider;
}
