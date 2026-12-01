import { getGoogleOAuthEnv } from "@/lib/googleDrive/env";
import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getDriveClient } from "@/lib/googleDrive/driveClient";
import { clearTokens } from "@/lib/googleDrive/tokenStore";
import type { GoogleAuthStatus } from "@/lib/googleDrive/types";

/**
 * 현재 Google Drive 연결 상태를 확인한다.
 * 저장된 토큰이 더 이상 유효하지 않으면(만료/취소 등) 자동으로 정리하고
 * 연결 안 됨 + 사유를 함께 반환한다.
 */
export async function getGoogleAuthStatus(): Promise<GoogleAuthStatus> {
  if (isReadOnlyDemo()) {
    return { connected: false, message: READ_ONLY_MESSAGE };
  }
  if (!getGoogleOAuthEnv()) {
    return {
      connected: false,
      message: "서버에 Google OAuth 환경변수가 설정되어 있지 않습니다.",
    };
  }

  const drive = await getDriveClient();
  if (!drive) {
    return { connected: false };
  }

  try {
    const about = await drive.about.get({ fields: "user(emailAddress)" });
    return {
      connected: true,
      email: about.data.user?.emailAddress ?? undefined,
    };
  } catch {
    await clearTokens();
    return {
      connected: false,
      message:
        "저장된 인증 정보가 만료되었거나 유효하지 않습니다. 다시 연결해주세요.",
    };
  }
}
