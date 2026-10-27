import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createOAuthClient } from "@/lib/googleDrive/oauthClient";
import { saveTokens } from "@/lib/googleDrive/tokenStore";

const STATE_COOKIE = "g_oauth_state";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  const cookieStore = await cookies();
  const expectedState = cookieStore.get(STATE_COOKIE)?.value;
  cookieStore.delete(STATE_COOKIE);

  if (oauthError) {
    return NextResponse.redirect(
      `${origin}/settings/google-drive?error=access_denied`
    );
  }

  // CSRF 방지: 로그인 시작 시 발급한 state 쿠키와 콜백으로 돌아온 state가
  // 정확히 일치하는지 확인한다. 일치하지 않으면 토큰 교환을 진행하지 않는다.
  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(
      `${origin}/settings/google-drive?error=state_mismatch`
    );
  }

  try {
    const client = createOAuthClient();
    const { tokens } = await client.getToken(code);
    await saveTokens(tokens);
  } catch {
    return NextResponse.redirect(
      `${origin}/settings/google-drive?error=token_exchange_failed`
    );
  }

  return NextResponse.redirect(
    `${origin}/settings/google-drive?connected=1`
  );
}
