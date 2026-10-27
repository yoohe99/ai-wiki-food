import type { ResearchMaterial, ResearchProject } from "@/lib/types";
import {
  buildMaterialsMarkdown,
  buildProjectInfoMarkdown,
  buildResearchMemoMarkdown,
  MATERIALS_FILE,
  PROJECT_INFO_FILE,
  RESEARCH_MEMO_FILE,
} from "@/lib/obsidian/exporter";
import { getDriveClient } from "@/lib/googleDrive/driveClient";
import {
  ensureAiDraftsFolder,
  ensureProjectFolder,
  ensureRootFolder,
  uploadMarkdownFile,
} from "@/lib/googleDrive/driveFs";
import type {
  GoogleDriveExportResult,
  GoogleDriveFileResult,
  GoogleExportFormat,
} from "@/lib/googleDrive/types";

function isAuthError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /invalid_grant|invalid_token|unauthorized|401/i.test(message);
}

export async function exportProjectToGoogleDrive(
  project: ResearchProject,
  materials: ResearchMaterial[],
  format: GoogleExportFormat
): Promise<GoogleDriveExportResult> {
  if (format === "google-doc") {
    return {
      success: false,
      files: [],
      message:
        "Google Docs 형식 저장은 아직 구현되지 않았습니다. 현재는 Markdown 저장만 지원합니다.",
    };
  }

  const drive = await getDriveClient();
  if (!drive) {
    return {
      success: false,
      files: [],
      message:
        "Google Drive에 연결되어 있지 않습니다. 설정 화면에서 먼저 Google 계정을 연결하세요.",
    };
  }

  let projectFolderId: string;
  try {
    const rootFolderId = await ensureRootFolder(drive);
    projectFolderId = await ensureProjectFolder(drive, rootFolderId, project.name);
    // AI 글쓰기 결과물을 저장할 폴더 구조만 미리 준비해 둔다 (AI 글쓰기 자체는 아직 미연결).
    await ensureAiDraftsFolder(drive, projectFolderId);
  } catch (err) {
    if (isAuthError(err)) {
      return {
        success: false,
        files: [],
        message:
          "Google 인증이 만료되었습니다. 설정 화면에서 다시 연결해주세요.",
      };
    }
    return {
      success: false,
      files: [],
      message: `Drive 폴더를 생성하지 못했습니다: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }

  const entries: [string, string][] = [
    [PROJECT_INFO_FILE, buildProjectInfoMarkdown(project)],
    [RESEARCH_MEMO_FILE, buildResearchMemoMarkdown(project, materials)],
    [MATERIALS_FILE, buildMaterialsMarkdown(project, materials)],
  ];

  const files: GoogleDriveFileResult[] = [];
  for (const [fileName, content] of entries) {
    const result = await uploadMarkdownFile(
      drive,
      projectFolderId,
      fileName,
      content
    );
    files.push({ fileName, ...result });
  }

  const hasError = files.some((f) => f.status === "error");
  const allSkipped = files.every((f) => f.status === "skipped");

  return {
    success: !hasError,
    files,
    message: hasError
      ? "일부 파일을 Google Drive에 저장하지 못했습니다. 아래 상세 내용을 확인하세요."
      : allSkipped
        ? "모든 파일이 이미 Drive에 있어 기존 내용을 그대로 보존했습니다."
        : "Google Drive에 저장을 완료했습니다.",
  };
}
