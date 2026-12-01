"use client";
// 브라우저용 Supabase 연결. 로그인 버튼에서 Google 로그인을 시작할 때만 사용한다.
// 데이터 읽기·쓰기는 모두 서버에서 한다.
import { createBrowserClient } from "@supabase/ssr";

export function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase 환경변수가 설정되지 않았습니다.");
  return createBrowserClient(url, anonKey);
}
