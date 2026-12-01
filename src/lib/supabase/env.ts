// Supabase 공개 설정(URL·anon 키)을 읽는다. 값은 어떤 로그나 응답에도 출력하지 않는다.
// anon 키는 브라우저에 공개되는 키이며, 실제 권한은 DB의 RLS가 정한다.
// Service Role Key는 앱에서 읽지도, 사용하지도 않는다.

export interface SupabaseEnv {
  url: string;
  anonKey: string;
}

export function getSupabaseEnv(): SupabaseEnv | null {
  // NEXT_PUBLIC_ 값은 빌드 때 브라우저 코드에 그대로 들어가므로 이름을 문자 그대로 적는다.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}
