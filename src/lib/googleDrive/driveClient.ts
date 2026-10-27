import { google, type drive_v3 } from "googleapis";
import { createOAuthClient } from "@/lib/googleDrive/oauthClient";
import { getStoredTokens, saveTokens } from "@/lib/googleDrive/tokenStore";

/**
 * 저장된 토큰으로 인증된 OAuth2 클라이언트를 반환한다.
 * refresh_token이 없으면(=연결되어 있지 않으면) null을 반환한다.
 * 토큰이 갱신되면(googleapis 내부에서 자동 처리) 저장소에도 반영한다.
 */
export async function getAuthenticatedClient() {
  const tokens = await getStoredTokens();
  if (!tokens || !tokens.refresh_token) {
    return null;
  }

  const client = createOAuthClient();
  client.setCredentials(tokens);
  client.on("tokens", (newTokens) => {
    void saveTokens(newTokens);
  });

  return client;
}

export async function getDriveClient(): Promise<drive_v3.Drive | null> {
  const auth = await getAuthenticatedClient();
  if (!auth) {
    return null;
  }
  return google.drive({ version: "v3", auth });
}
