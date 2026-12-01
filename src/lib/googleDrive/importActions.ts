"use server";

import { revalidatePath } from "next/cache";
import { getActionDenial, getCurrentUser } from "@/lib/auth/dal";
import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getAuthenticatedClient, getDriveClient } from "@/lib/googleDrive/driveClient";
import { ensureRootFolder } from "@/lib/googleDrive/driveFs";
import { getGoogleOAuthEnv, isPerUserDriveMode, isPerUserDriveReady } from "@/lib/googleDrive/env";
import { importDriveFile, isValidDriveFileId, PICKER_MIME_TYPES, type DriveImportOutcome } from "@/lib/googleDrive/importFiles";
import { clearTokens, getStoredTokens } from "@/lib/googleDrive/tokenStore";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// 자료실 › Google Drive 가져오기 서버 액션.
// - 로그인 모드 + 사용자별 저장소(Supabase)에서만 동작한다(파일 복사에 Supabase Storage를 쓰므로).
// - 브라우저에는 Picker 실행에 필요한 짧은 수명 access token만 보낸다. refresh token·Client Secret은 보내지 않는다.

async function guard(): Promise<string | null> {
  if (isReadOnlyDemo()) return READ_ONLY_MESSAGE;
  if (!isPerUserDriveMode() || !isPerUserDriveReady()) {
    return "Drive 가져오기는 로그인 모드 + Supabase 저장소 + DRIVE_TOKEN_ENC_KEY 설정이 모두 준비되어야 사용할 수 있습니다.";
  }
  if (!getGoogleOAuthEnv()) return "서버에 Google OAuth 환경변수가 설정되어 있지 않습니다.";
  return getActionDenial("personal");
}

export type PickerSession =
  | { ok: false; message: string; reconnect?: boolean }
  | {
      ok: true;
      accessToken: string;
      expiresAt: number | null;
      apiKey: string;
      appId: string;
      mimeTypes: string[];
      parentFolderId: string | null;
    };

/**
 * Picker를 열 때만 호출한다. 서버에서 refresh token으로 access token을 받아 그 값만 돌려준다.
 * startInAiWiki면 앱 전용 AI-WIKI 폴더(없으면 생성)를 Picker 시작 위치로 쓴다.
 */
export async function getPickerSessionAction(startInAiWiki: boolean): Promise<PickerSession> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };
  const apiKey = (process.env.GOOGLE_PICKER_API_KEY ?? "").trim();
  const appId = (process.env.GOOGLE_CLOUD_PROJECT_NUMBER ?? "").trim();
  if (!apiKey || !/^\d+$/.test(appId)) {
    return { ok: false, message: "서버에 Google Picker 설정(GOOGLE_PICKER_API_KEY, GOOGLE_CLOUD_PROJECT_NUMBER)이 없습니다." };
  }
  const auth = await getAuthenticatedClient();
  if (!auth) return { ok: false, message: "Google Drive가 연결되어 있지 않습니다.", reconnect: true };
  try {
    const { token } = await auth.getAccessToken();
    if (!token) throw new Error("no token");
    let parentFolderId: string | null = null;
    if (startInAiWiki) {
      const drive = await getDriveClient();
      if (drive) parentFolderId = await ensureRootFolder(drive);
    }
    return {
      ok: true,
      accessToken: token,
      expiresAt: auth.credentials.expiry_date ?? null,
      apiKey,
      appId,
      mimeTypes: PICKER_MIME_TYPES,
      parentFolderId,
    };
  } catch {
    return { ok: false, message: "Google Drive 인증이 만료되었습니다. 다시 연결해 주세요.", reconnect: true };
  }
}

/** 선택한 파일 1건을 가져온다(화면이 한 건씩 차례로 불러 진행 상태를 보여 준다). */
export async function importDriveFileAction(fileId: unknown): Promise<DriveImportOutcome> {
  const id = typeof fileId === "string" ? fileId : "";
  const denied = await guard();
  if (denied) return { status: "failed", fileId: id, fileName: "", message: denied };
  if (!isValidDriveFileId(fileId)) return { status: "failed", fileId: id, fileName: "", message: "잘못된 파일 ID입니다." };
  const user = await getCurrentUser();
  const drive = await getDriveClient();
  if (!user || !drive) return { status: "failed", fileId: id, fileName: "", message: "Google Drive가 연결되어 있지 않습니다." };
  const db = await createSupabaseServerClient();
  try {
    const outcome = await importDriveFile({ drive, db, userId: user.id }, fileId);
    if (outcome.status === "done") {
      revalidatePath("/library");
      revalidatePath("/library/drive");
    }
    return outcome;
  } catch {
    return { status: "failed", fileId: id, fileName: "", message: "가져오는 중 오류가 발생했습니다. 다시 시도해 주세요." };
  }
}

export interface DriveDisconnectState {
  status: "idle" | "success" | "error";
  message: string;
}

/** 본인 Drive 연결 해제: Google에 토큰 취소를 요청하고 저장된 암호문을 지운다(가져온 자료는 남는다). */
export async function disconnectMyDriveAction(): Promise<DriveDisconnectState> {
  const denied = await guard();
  if (denied) return { status: "error", message: denied };
  const tokens = await getStoredTokens();
  const auth = await getAuthenticatedClient();
  if (auth && tokens?.refresh_token) {
    try {
      await auth.revokeToken(tokens.refresh_token);
    } catch {
      // 이미 취소된 토큰이어도 저장된 값은 지운다.
    }
  }
  await clearTokens();
  revalidatePath("/library/drive");
  return { status: "success", message: "Google Drive 연결을 해제했습니다. 가져온 자료는 자료실에 그대로 남아 있습니다." };
}
