import { NextResponse } from "next/server";
import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getApiDenial } from "@/lib/auth/dal";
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
  // 읽기 전용 시연판에서는 AI를 호출하지 않는다(connected: false → 화면에 안내로 표시).
  if (isReadOnlyDemo()) {
    return NextResponse.json(
      { connected: false, success: false, message: READ_ONLY_MESSAGE },
      { status: 403 }
    );
  }
  // 로그인 모드: 비로그인 401, 권한 없음 403(로컬 모드에서는 항상 허용).
  const authDenied = await getApiDenial("ai");
  if (authDenied) return authDenied;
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
