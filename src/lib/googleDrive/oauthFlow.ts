// Drive OAuth 시작·콜백에서 함께 쓰는 쿠키 이름과 돌아갈 화면 규칙.
// 돌아갈 화면은 정해진 목록에서만 고른다(외부 주소로 보내는 오픈 리다이렉트 방지).

export const STATE_COOKIE = "g_oauth_state";
export const USER_COOKIE = "g_oauth_uid";
export const RETURN_COOKIE = "g_oauth_return";

const RETURN_PATHS = ["/settings/google-drive", "/library/drive"] as const;
export type DriveReturnPath = (typeof RETURN_PATHS)[number];

export function safeDriveReturnPath(value: string | null | undefined): DriveReturnPath {
  return (RETURN_PATHS as readonly string[]).includes(value ?? "")
    ? (value as DriveReturnPath)
    : "/settings/google-drive";
}

export const oauthCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  maxAge: 600,
  path: "/",
};

/** 연결 화면에 보여 줄 오류 문구(?error=코드). */
export const DRIVE_OAUTH_ERRORS: Record<string, string> = {
  env_missing: "서버에 Google OAuth 환경변수가 설정되어 있지 않습니다.",
  access_denied: "Google 계정 연결을 취소했습니다.",
  state_mismatch: "보안 검증에 실패했습니다(state 불일치). 다시 시도해주세요.",
  token_exchange_failed: "Google과의 인증 토큰 교환에 실패했습니다.",
  user_mismatch: "연결을 시작한 계정과 지금 로그인한 계정이 다릅니다. 다시 시도해주세요.",
  login_mode:
    "로그인 모드에서 사용자별 Drive 저장 설정(Supabase 저장소·DRIVE_TOKEN_ENC_KEY)이 준비되지 않아 Google Drive 연결을 사용할 수 없습니다.",
};
