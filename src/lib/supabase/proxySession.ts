// proxy.ts에서 쓰는 로그인 유지(토큰 갱신)와 로그인 여부 확인.
// 쿠키의 토큰을 getClaims()로 검증한다(서명 확인). DB는 조회하지 않는다(빠른 1차 확인).
// 역할(관리자 여부)과 실제 권한은 서버 함수의 DAL과 DB의 RLS가 다시 확인한다.
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseEnv } from "@/lib/supabase/env";

export async function updateSession(
  request: NextRequest,
  env: SupabaseEnv
): Promise<{ response: NextResponse; userId: string | null }> {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        // 로그인 쿠키가 담긴 응답은 CDN·프록시에 캐시되면 안 된다.
        for (const [key, value] of Object.entries(headers ?? {})) {
          response.headers.set(key, value);
        }
      },
    },
  });

  let userId: string | null = null;
  try {
    const { data, error } = await supabase.auth.getClaims();
    const sub = data?.claims?.sub;
    if (!error && typeof sub === "string" && sub) userId = sub;
  } catch {
    userId = null; // 검증 실패 = 비로그인으로 처리(안전한 쪽)
  }
  return { response, userId };
}
