"use server";

import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getActionDenial } from "@/lib/auth/dal";

import { revalidatePath } from "next/cache";
import { getStore } from "@/lib/storage";
import { saveAiDraftToGoogleDrive } from "@/lib/googleDrive/aiDraftExporter";
import { exportProjectToGoogleDrive } from "@/lib/googleDrive/exporter";
import { clearTokens } from "@/lib/googleDrive/tokenStore";
import type {
  GoogleDriveExportResult,
  GoogleExportFormat,
} from "@/lib/googleDrive/types";

export interface DisconnectActionState {
  status: "idle" | "success" | "error";
  message: string;
}

export async function disconnectGoogleAction(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  prevState: DisconnectActionState,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  formData: FormData
): Promise<DisconnectActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied };
  await clearTokens();
  revalidatePath("/settings/google-drive");
  revalidatePath("/projects");

  return { status: "success", message: "Google Drive 연결을 해제했습니다." };
}

export interface GoogleExportActionState {
  status: "idle" | "success" | "partial" | "error";
  message: string;
  result?: GoogleDriveExportResult;
}

export async function exportProjectToGoogleDriveAction(
  projectId: string,
  prevState: GoogleExportActionState,
  formData: FormData
): Promise<GoogleExportActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied };
  const format = (formData.get("format") as GoogleExportFormat) || "markdown";

  const project = await getStore().getProject(projectId);
  if (!project) {
    return { status: "error", message: "프로젝트를 찾을 수 없습니다." };
  }

  const materials = await getStore().listMaterials(projectId);
  const result = await exportProjectToGoogleDrive(project, materials, format);

  if (!result.success) {
    return { status: "error", message: result.message, result };
  }

  const hasSkipped = result.files.some((f) => f.status === "skipped");

  return {
    status: hasSkipped ? "partial" : "success",
    message: result.message,
    result,
  };
}

export interface SaveDraftActionState {
  status: "idle" | "success" | "error";
  message: string;
  fileName?: string;
}

/**
 * AI 글쓰기 화면에서 생성된 초안을 Google Drive의 "AI 초안" 폴더에 저장한다.
 * projectId/topic/writingTypeLabel/draft는 모두 폼 필드로 전달된다
 * (프로젝트가 사용자의 선택에 따라 바뀌므로 바인딩 대신 FormData로 받는다).
 */
export async function saveAiDraftToGoogleDriveAction(
  prevState: SaveDraftActionState,
  formData: FormData
): Promise<SaveDraftActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied };
  const projectId = String(formData.get("projectId") ?? "").trim();
  const topic = String(formData.get("topic") ?? "").trim();
  const writingTypeLabel = String(formData.get("writingTypeLabel") ?? "").trim();
  const draft = String(formData.get("draft") ?? "");

  if (!projectId) {
    return { status: "error", message: "저장할 프로젝트를 선택하세요." };
  }

  const result = await saveAiDraftToGoogleDrive(
    projectId,
    topic,
    writingTypeLabel,
    draft
  );

  return {
    status: result.success ? "success" : "error",
    message: result.message,
    fileName: result.fileName,
  };
}
