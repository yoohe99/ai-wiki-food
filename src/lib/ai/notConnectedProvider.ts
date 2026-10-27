import type { AiWritingProvider, AiWritingResult } from "@/lib/ai/types";

/**
 * 실제 AI 모델이 아직 연결되지 않았음을 명시적으로 알려주는 Provider.
 * 가짜 결과를 생성하지 않고, 연동이 필요하다는 사실만 반환한다.
 * 추후 실제 AI API(Gemini 등)를 연결할 Provider로 교체하면 된다.
 */
export class NotConnectedAiProvider implements AiWritingProvider {
  async generateDraft(): Promise<AiWritingResult> {
    return {
      connected: false,
      success: false,
      message:
        "AI 글쓰기 기능이 아직 연결되지 않았습니다. 서버에 GEMINI_API_KEY 환경변수를 설정하면 실제 AI가 초안을 작성합니다.",
    };
  }
}
