import { NextResponse } from "next/server";
import { getAiWritingProvider } from "@/lib/ai";
import type { AiWritingRequest, WritingType } from "@/lib/ai/types";

const VALID_TYPES: WritingType[] = [
  "introduction",
  "literature-review",
  "methodology",
  "conclusion",
  "summary",
];

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);

  if (
    !body ||
    typeof body.topic !== "string" ||
    typeof body.keyPoints !== "string" ||
    !VALID_TYPES.includes(body.writingType)
  ) {
    return NextResponse.json(
      { connected: false, success: false, message: "입력값이 올바르지 않습니다." },
      { status: 400 }
    );
  }

  const aiRequest: AiWritingRequest = {
    topic: body.topic,
    keyPoints: body.keyPoints,
    writingType: body.writingType,
  };

  const result = await getAiWritingProvider().generateDraft(aiRequest);

  // connected: false  → AI가 아예 설정되어 있지 않음 (501 Not Implemented)
  // connected: true, success: false → 연결은 되어 있으나 이번 요청이 실패 (502 Bad Gateway)
  // connected: true, success: true  → 정상 생성 (200)
  const status = !result.connected ? 501 : result.success ? 200 : 502;

  return NextResponse.json(result, { status });
}
