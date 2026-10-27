// AI 글쓰기 기능에 필요한 환경변수를 읽고 검증한다.
// 실제 키 값은 어떤 로그나 응답에도 절대 출력하지 않는다.

export interface GeminiEnv {
  apiKey: string;
}

export function getGeminiEnv(): GeminiEnv | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return { apiKey };
}
