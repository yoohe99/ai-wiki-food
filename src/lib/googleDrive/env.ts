import { isReadOnlyDemo } from "@/lib/demoMode";
import { hasPerUserStorage, isSupabaseAuth } from "@/lib/auth/mode";
import { getTokenKey } from "@/lib/googleDrive/tokenCrypto";
// Google OAuth 환경변수를 읽고 검증한다.
// 실제 값은 어떤 로그나 응답에도 절대 출력하지 않는다.

export interface GoogleOAuthEnv {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function getGoogleOAuthEnv(): GoogleOAuthEnv | null {
  // 읽기 전용 시연판에서는 Google 연동을 쓰지 않는다(로그인·Drive 호출 없음).
  if (isReadOnlyDemo()) return null;
  // 로그인 모드에서 사용자별 토큰 저장소가 준비되지 않았으면 Drive 연결을 쓰지 않는다
  // (공용 토큰 파일을 여러 사용자가 함께 쓰면 안 된다). 로그인(Supabase Auth)과 Drive는 서로 다른 Google 앱이다.
  if (isDriveDisabledByLoginMode()) return null;
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    return null;
  }

  return { clientId, clientSecret, redirectUri };
}

/**
 * 사용자별 Drive 연결 모드인지(로그인 모드). 이때 토큰은 data/google-tokens.json(공용 파일)이 아니라
 * Supabase drive_connections 표에 사용자별로 암호화해 저장한다. 로컬 모드는 지금처럼 파일 1개를 쓴다.
 */
export function isPerUserDriveMode(): boolean {
  return isSupabaseAuth();
}

/** 사용자별 Drive 저장에 필요한 준비(Supabase 저장소 + 암호화 키)가 되어 있는지. */
export function isPerUserDriveReady(): boolean {
  return hasPerUserStorage() && getTokenKey() !== null;
}

/** 로그인 모드인데 사용자별 토큰 저장소가 준비되지 않아 Drive 연결이 꺼져 있는지(설정 화면 안내용). */
export function isDriveDisabledByLoginMode(): boolean {
  return isPerUserDriveMode() && !isPerUserDriveReady();
}
