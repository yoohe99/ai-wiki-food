import { google } from "googleapis";
import { getGoogleOAuthEnv } from "@/lib/googleDrive/env";

// 최소 권한 원칙: 앱이 직접 만든 파일에만 접근하는 drive.file scope만 사용한다.
export const DRIVE_SCOPES = ["https://www.googleapis.com/auth/drive.file"];

export function createOAuthClient() {
  const env = getGoogleOAuthEnv();
  if (!env) {
    throw new Error(
      "Google OAuth 환경변수가 설정되어 있지 않습니다. .env.local에 GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI를 설정하세요."
    );
  }

  return new google.auth.OAuth2(
    env.clientId,
    env.clientSecret,
    env.redirectUri
  );
}

export function buildAuthUrl(
  client: ReturnType<typeof createOAuthClient>,
  state: string
): string {
  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: DRIVE_SCOPES,
    state,
  });
}
