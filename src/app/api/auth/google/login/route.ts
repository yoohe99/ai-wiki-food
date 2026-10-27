import { randomUUID } from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getGoogleOAuthEnv } from "@/lib/googleDrive/env";
import { buildAuthUrl, createOAuthClient } from "@/lib/googleDrive/oauthClient";

const STATE_COOKIE = "g_oauth_state";

export async function GET(request: Request) {
  const origin = new URL(request.url).origin;

  if (!getGoogleOAuthEnv()) {
    return NextResponse.redirect(
      `${origin}/settings/google-drive?error=env_missing`
    );
  }

  const client = createOAuthClient();
  const state = randomUUID();
  const authUrl = buildAuthUrl(client, state);

  const cookieStore = await cookies();
  cookieStore.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 600,
    path: "/",
  });

  return NextResponse.redirect(authUrl);
}
