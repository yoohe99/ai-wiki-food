import { getDriveClient } from "@/lib/googleDrive/driveClient";
import {
  ensureAiDraftsFolder,
  ensureProjectFolder,
  ensureRootFolder,
  uploadUniqueMarkdownFile,
} from "@/lib/googleDrive/driveFs";
import type { SaveAiDraftResult } from "@/lib/googleDrive/types";
import { sanitizeFolderName } from "@/lib/obsidian/paths";
import { getStore } from "@/lib/storage";

function isAuthError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /invalid_grant|invalid_token|unauthorized|401/i.test(message);
}

function formatDateForFileName(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildBaseFileName(topic: string, writingTypeLabel: string): string {
  const dateStr = formatDateForFileName(new Date());
  const topicPart = sanitizeFolderName(topic).slice(0, 60);
  const typePart = writingTypeLabel ? sanitizeFolderName(writingTypeLabel) : "";
  return [dateStr, topicPart, typePart].filter(Boolean).join("_");
}

/**
 * AI 글쓰기 화면에서 생성된 초안 텍스트를 Google Drive의
 * "<프로젝트 폴더>/AI 초안/" 하위에 Markdown 파일로 저장한다.
 *
 * 이 함수는 draft 문자열만 입력으로 받는 독립적인 저장 기능이며,
 * 실제로 Gemini가 그 글을 생성했는지 여부와는 무관하게 동작·테스트할 수 있다.
 * (프로젝트 정보/연구 메모/논문 자료를 내보내는 기존 exporter.ts와는 별개 경로다.)
 */
export async function saveAiDraftToGoogleDrive(
  projectId: string,
  topic: string,
  writingTypeLabel: string,
  draft: string
): Promise<SaveAiDraftResult> {
  if (!draft.trim()) {
    return { success: false, message: "저장할 초안 내용이 없습니다." };
  }

  const drive = await getDriveClient();
  if (!drive) {
    return {
      success: false,
      message:
        "Google Drive에 연결되어 있지 않습니다. 설정 화면에서 먼저 Google 계정을 연결하세요.",
    };
  }

  const project = await getStore().getProject(projectId);
  if (!project) {
    return { success: false, message: "저장할 프로젝트를 찾을 수 없습니다." };
  }

  try {
    const rootFolderId = await ensureRootFolder(drive);
    const projectFolderId = await ensureProjectFolder(
      drive,
      rootFolderId,
      project.name
    );
    const aiDraftsFolderId = await ensureAiDraftsFolder(drive, projectFolderId);

    const baseFileName = buildBaseFileName(topic, writingTypeLabel);
    const result = await uploadUniqueMarkdownFile(
      drive,
      aiDraftsFolderId,
      baseFileName,
      draft
    );

    if (result.status === "error") {
      return { success: false, message: result.message };
    }

    return { success: true, fileName: result.fileName, message: result.message };
  } catch (err) {
    if (isAuthError(err)) {
      return {
        success: false,
        message: "Google 인증이 만료되었습니다. 설정 화면에서 다시 연결해주세요.",
      };
    }
    return {
      success: false,
      message: `Drive에 저장하지 못했습니다: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}
