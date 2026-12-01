import { randomUUID } from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/dal";
import { getGoogleOAuthEnv, isDriveDisabledByLoginMode, isPerUserDriveMode } from "@/lib/googleDrive/env";
import { buildAuthUrl, createOAuthClient } from "@/lib/googleDrive/oauthClient";
import {
  oauthCookieOptions,
  RETURN_COOKIE,
  safeDriveReturnPath,
  STATE_COOKIE,
  USER_COOKIE,
} from "@/lib/googleDrive/oauthFlow";

// Google Drive 연결 시작(drive.file 권한만). Supabase 로그인과는 다른 OAuth 클라이언트다.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const returnTo = safeDriveReturnPath(url.searchParams.get("returnTo"));

  // 로그인 모드인데 사용자별 토큰 저장 준비(Supabase 저장소 + 암호화 키)가 안 됐으면 연결하지 않는다.
  if (isDriveDisabledByLoginMode()) {
    return NextResponse.redirect(`${origin}${returnTo}?error=login_mode`);
  }
  if (!getGoogleOAuthEnv()) {
    return NextResponse.redirect(`${origin}${returnTo}?error=env_missing`);
  }

  // 로그인 모드: 연결을 시작한 사용자를 기억해 두고, 콜백에서 같은 사용자인지 다시 확인한다.
  let userId = "";
  if (isPerUserDriveMode()) {
    const user = await getCurrentUser();
    if (!user) return NextResponse.redirect(`${origin}/login?next=${encodeURIComponent(returnTo)}`);
    userId = user.id;
  }

  const client = createOAuthClient();
  const state = randomUUID();
  const authUrl = buildAuthUrl(client, state);

  const cookieStore = await cookies();
  cookieStore.set(STATE_COOKIE, state, oauthCookieOptions);
  cookieStore.set(RETURN_COOKIE, returnTo, oauthCookieOptions);
  if (userId) cookieStore.set(USER_COOKIE, userId, oauthCookieOptions);
  else cookieStore.delete(USER_COOKIE);

  return NextResponse.redirect(authUrl);
}
