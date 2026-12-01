import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { google } from "googleapis";
import { getCurrentUser } from "@/lib/auth/dal";
import { isDriveDisabledByLoginMode, isPerUserDriveMode } from "@/lib/googleDrive/env";
import { createOAuthClient } from "@/lib/googleDrive/oauthClient";
import { RETURN_COOKIE, safeDriveReturnPath, STATE_COOKIE, USER_COOKIE } from "@/lib/googleDrive/oauthFlow";
import { saveTokens } from "@/lib/googleDrive/tokenStore";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const cookieStore = await cookies();
  const expectedState = cookieStore.get(STATE_COOKIE)?.value;
  const startedBy = cookieStore.get(USER_COOKIE)?.value ?? "";
  const returnTo = safeDriveReturnPath(cookieStore.get(RETURN_COOKIE)?.value);
  cookieStore.delete(STATE_COOKIE);
  cookieStore.delete(USER_COOKIE);
  cookieStore.delete(RETURN_COOKIE);
  const back = (query: string) => NextResponse.redirect(`${origin}${returnTo}?${query}`);

  if (isDriveDisabledByLoginMode()) return back("error=login_mode");

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (url.searchParams.get("error")) return back("error=access_denied");

  // CSRF 방지: 시작할 때 발급한 state 쿠키와 콜백으로 돌아온 state가 정확히 같아야 한다.
  if (!code || !state || !expectedState || state !== expectedState) {
    return back("error=state_mismatch");
  }

  // 로그인 모드: 연결을 시작한 사용자와 지금 로그인한 사용자가 같아야 토큰을 저장한다.
  if (isPerUserDriveMode()) {
    const user = await getCurrentUser();
    if (!user || !startedBy || user.id !== startedBy) return back("error=user_mismatch");
  }

  try {
    const client = createOAuthClient();
    const { tokens } = await client.getToken(code);
    let email: string | undefined;
    if (isPerUserDriveMode()) {
      // 화면 표시용 Google 계정 이메일(drive.file 권한으로 about.get 사용 가능). 실패해도 연결은 저장한다.
      try {
        client.setCredentials(tokens);
        const about = await google.drive({ version: "v3", auth: client }).about.get({ fields: "user(emailAddress)" });
        email = about.data.user?.emailAddress ?? "";
      } catch {
        email = "";
      }
    }
    await saveTokens(tokens, email);
  } catch {
    return back("error=token_exchange_failed");
  }

  return back("connected=1");
}
