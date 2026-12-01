// Google 로그인 완료 처리(Supabase Auth PKCE 코드 → 로그인 세션).
// Google Drive 연결(/api/auth/google/*)과는 다른 경로·다른 Google 앱이다.
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseAuth } from "@/lib/auth/mode";
import { isGoogleUser, safeNextPath, shouldClaimInitialAdmin } from "@/lib/auth/policy";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const NEXT_COOKIE = "aw_login_next";

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const toLogin = (error: string) => NextResponse.redirect(`${origin}/login?error=${error}`);

  if (!isSupabaseAuth()) return NextResponse.redirect(`${origin}/`);
  if (!getSupabaseEnv()) return toLogin("config");

  const code = request.nextUrl.searchParams.get("code");
  if (!code || request.nextUrl.searchParams.get("error")) return toLogin("oauth");

  const supabase = await createSupabaseServerClient();
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) return toLogin("exchange");

  // 세션을 Auth 서버에서 다시 확인한다.
  const { data, error: userError } = await supabase.auth.getUser();
  if (userError || !data.user) return toLogin("exchange");

  // Google 계정만 허용(이메일·비밀번호 등으로 만든 계정은 바로 로그아웃).
  if (!isGoogleUser(data.user)) {
    await supabase.auth.signOut();
    return toLogin("google_only");
  }

  // 최초 관리자: 서버 환경변수와 Google 인증 이메일이 같을 때만 DB 함수를 호출하고,
  // DB(claim_initial_admin)가 계정·Google 신원·설정 이메일을 다시 확인한 뒤 지정한다.
  if (shouldClaimInitialAdmin(data.user, process.env.INITIAL_ADMIN_EMAIL)) {
    const { error: claimError } = await supabase.rpc("claim_initial_admin");
    if (claimError) console.error("[auth] 최초 관리자 지정 함수 호출 실패:", claimError.code ?? "unknown");
  }

  // 가입 트리거가 만든 프로필이 있어야 역할을 확인할 수 있다.
  const { data: profile } = await supabase.from("profiles").select("id").eq("id", data.user.id).maybeSingle();
  if (!profile) {
    await supabase.auth.signOut();
    return toLogin("no_profile");
  }

  const cookieStore = await cookies();
  const next = safeNextPath(cookieStore.get(NEXT_COOKIE)?.value);
  cookieStore.delete(NEXT_COOKIE);
  return NextResponse.redirect(`${origin}${next}`);
}
