import { NextResponse } from "next/server";
import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getApiDenial } from "@/lib/auth/dal";
import type { GroundedDraftResponse } from "@/lib/ai/writing/groundedTypes";
import { runGroundedDraft } from "@/lib/ai/writing/groundedService";

// 자료 기반 AI 글쓰기. 기존 글쓰기(/api/ai/draft)와 분리된 경로이며, 응답 틀
// (connected·success·message)은 기존과 같게 맞추고 결과는 result에 담는다.
export async function POST(request: Request) {
  // 읽기 전용 시연판에서는 AI를 호출하지 않는다(connected: false → 화면에 안내로 표시).
  if (isReadOnlyDemo()) {
    return NextResponse.json<GroundedDraftResponse>(
      { connected: false, success: false, message: READ_ONLY_MESSAGE },
      { status: 403 }
    );
  }
  // 로그인 모드: 비로그인 401, 권한 없음 403(로컬 모드에서는 항상 허용).
  const authDenied = await getApiDenial("ai");
  if (authDenied) return authDenied;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json<GroundedDraftResponse>(
      { connected: false, success: false, message: "입력값이 올바르지 않습니다." },
      { status: 400 }
    );
  }

  const run = await runGroundedDraft(body);
  if (run.ok) {
    return NextResponse.json<GroundedDraftResponse>({
      connected: true,
      success: true,
      message: "선택한 자료를 근거로 글을 작성했습니다.",
      result: run.result,
    });
  }

  // precondition: 400 / duplicate: 409 / not-configured: 501 / failed: 502
  const status =
    run.stage === "precondition" ? 400 : run.stage === "duplicate" ? 409 : run.stage === "not-configured" ? 501 : 502;
  return NextResponse.json<GroundedDraftResponse>(
    { connected: run.stage !== "not-configured", success: false, message: run.message },
    { status }
  );
}
