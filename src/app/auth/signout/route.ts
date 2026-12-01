// 로그아웃(POST만 허용: 링크·이미지로 몰래 로그아웃시키는 요청 방지).
// Supabase 로그인 세션만 끝낸다. Google Drive 연결 상태는 건드리지 않는다.
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseAuth } from "@/lib/auth/mode";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const origin = request.nextUrl.origin;
  // 다른 사이트에서 보낸 로그아웃 요청은 무시한다.
  const from = request.headers.get("origin");
  if (from && from !== origin) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  if (!isSupabaseAuth()) return NextResponse.redirect(`${origin}/`, { status: 303 });
  if (getSupabaseEnv()) {
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut();
    } catch {
      // 세션이 이미 없어도 로그인 화면으로 보낸다.
    }
  }
  return NextResponse.redirect(`${origin}/login`, { status: 303 });
}
