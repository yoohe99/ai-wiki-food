// Next.js 16 proxy: 로그인 모드(AUTH_MODE=supabase)에서만 동작한다.
// - 로그인 유지: 요청마다 Supabase 토큰을 확인·갱신해 쿠키에 다시 쓴다.
// - 비로그인 차단: 화면 요청은 /login으로 보내고, API 요청은 401 JSON으로 거절한다.
// - 로컬 모드·읽기 전용 시연판(AUTH_MODE 없음)에서는 아무것도 하지 않고 그대로 통과시킨다.
// proxy는 빠른 1차 차단이다. 역할 확인과 실제 권한 검사는 서버 함수의 DAL(src/lib/auth/dal.ts)과 DB의 RLS가 한다.
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseAuth } from "@/lib/auth/mode";
import { isPublicPath } from "@/lib/auth/policy";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { updateSession } from "@/lib/supabase/proxySession";

export async function proxy(request: NextRequest) {
  if (!isSupabaseAuth()) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");
  const env = getSupabaseEnv();

  // 로그인 모드인데 Supabase 설정이 없으면 모두 막는다(설정 누락으로 열리는 일이 없게).
  if (!env) {
    if (isPublicPath(pathname)) return NextResponse.next();
    if (isApi) {
      return NextResponse.json(
        { connected: false, success: false, error: "auth_config", message: "서버의 로그인 설정이 완료되지 않았습니다." },
        { status: 503 }
      );
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "?error=config";
    return NextResponse.redirect(url);
  }

  const { response, userId } = await updateSession(request, env);
  if (userId || isPublicPath(pathname)) return response;

  if (isApi) {
    return NextResponse.json(
      { connected: false, success: false, error: "unauthorized", message: "로그인이 필요합니다. 다시 로그인해 주세요." },
      { status: 401 }
    );
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  if (pathname !== "/") url.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(url);
}

export const config = {
  // 정적 파일·이미지·파비콘은 제외하고 나머지 모든 화면·API·Server Action 요청에 적용한다.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
