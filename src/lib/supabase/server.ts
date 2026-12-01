// 서버용 Supabase 연결(Server Component·Server Action·Route Handler).
// 요청마다 새로 만들고, 요청 쿠키에 담긴 로그인 사용자 권한으로 동작한다(RLS 적용).
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseEnv } from "@/lib/supabase/env";

export async function createSupabaseServerClient() {
  const env = getSupabaseEnv();
  if (!env) throw new Error("Supabase 환경변수가 설정되지 않았습니다.");
  const cookieStore = await cookies();
  return createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Component에서는 쿠키를 쓸 수 없다. 로그인 유지(토큰 갱신)는 proxy.ts가 맡는다.
        }
      },
    },
  });
}
