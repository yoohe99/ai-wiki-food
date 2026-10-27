import type { drive_v3 } from "googleapis";
import { sanitizeFolderName } from "@/lib/obsidian/paths";
import type { GoogleDriveFileStatus } from "@/lib/googleDrive/types";

const ROOT_FOLDER_NAME = "AI-WIKI";
const AI_DRAFTS_FOLDER_NAME = "AI 초안";

function escapeForQuery(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function findFolder(
  drive: drive_v3.Drive,
  name: string,
  parentId?: string
): Promise<string | null> {
  const parentClause = parentId
    ? ` and '${parentId}' in parents`
    : " and 'root' in parents";
  const q = `name='${escapeForQuery(
    name
  )}' and mimeType='application/vnd.google-apps.folder' and trashed=false${parentClause}`;

  const res = await drive.files.list({
    q,
    fields: "files(id, name)",
    pageSize: 1,
    spaces: "drive",
  });

  return res.data.files?.[0]?.id ?? null;
}

async function createFolder(
  drive: drive_v3.Drive,
  name: string,
  parentId?: string
): Promise<string> {
  const res = await drive.files.create({
    requestBody: {
      name,
      mimeType: "application/vnd.google-apps.folder",
      parents: parentId ? [parentId] : undefined,
    },
    fields: "id",
  });

  if (!res.data.id) {
    throw new Error("Drive 폴더 생성 응답에 id가 없습니다.");
  }
  return res.data.id;
}

/** 같은 이름의 폴더가 있으면 재사용하고, 없으면 새로 만든다. */
export async function ensureFolder(
  drive: drive_v3.Drive,
  name: string,
  parentId?: string
): Promise<string> {
  const existing = await findFolder(drive, name, parentId);
  if (existing) {
    return existing;
  }
  return createFolder(drive, name, parentId);
}

export async function ensureRootFolder(
  drive: drive_v3.Drive
): Promise<string> {
  return ensureFolder(drive, ROOT_FOLDER_NAME);
}

export async function ensureProjectFolder(
  drive: drive_v3.Drive,
  rootFolderId: string,
  projectName: string
): Promise<string> {
  return ensureFolder(
    drive,
    sanitizeFolderName(projectName),
    rootFolderId
  );
}

/** AI 글쓰기 결과물을 저장할 하위 폴더. 폴더 구조만 미리 준비해 둔다. */
export async function ensureAiDraftsFolder(
  drive: drive_v3.Drive,
  projectFolderId: string
): Promise<string> {
  return ensureFolder(drive, AI_DRAFTS_FOLDER_NAME, projectFolderId);
}

export async function findFileInFolder(
  drive: drive_v3.Drive,
  name: string,
  parentId: string
): Promise<string | null> {
  const q = `name='${escapeForQuery(
    name
  )}' and '${parentId}' in parents and trashed=false`;

  const res = await drive.files.list({
    q,
    fields: "files(id, name)",
    pageSize: 1,
    spaces: "drive",
  });

  return res.data.files?.[0]?.id ?? null;
}

/**
 * Markdown 파일을 업로드한다. 같은 이름의 파일이 이미 폴더 안에 있으면
 * 절대 덮어쓰지 않고 건너뛴다 (옵시디언 연동과 동일한 정책).
 */
export async function uploadMarkdownFile(
  drive: drive_v3.Drive,
  parentId: string,
  fileName: string,
  content: string
): Promise<{ status: GoogleDriveFileStatus; message: string }> {
  try {
    const existingId = await findFileInFolder(drive, fileName, parentId);
    if (existingId) {
      return {
        status: "skipped",
        message:
          "Google Drive에 동일한 이름의 파일이 이미 있어 기존 내용을 보존하고 건너뛰었습니다.",
      };
    }

    await drive.files.create({
      requestBody: {
        name: fileName,
        parents: [parentId],
        mimeType: "text/markdown",
      },
      media: {
        mimeType: "text/markdown",
        body: content,
      },
      fields: "id",
    });

    return { status: "created", message: "Google Drive에 새 파일로 생성했습니다." };
  } catch (err) {
    return {
      status: "error",
      message: `Drive 업로드에 실패했습니다: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}

/**
 * baseFileName(확장자 제외)에 해당하는 이름이 폴더 안에 이미 있으면
 * " (2)", " (3)"... 을 붙여 비어 있는 이름을 찾는다.
 */
async function findAvailableFileName(
  drive: drive_v3.Drive,
  parentId: string,
  baseFileName: string,
  extension: string
): Promise<string> {
  let candidate = `${baseFileName}${extension}`;
  let suffix = 2;

  // 동일 폴더 안에서 충돌이 없을 때까지 순차적으로 번호를 붙여 확인한다.
  while (await findFileInFolder(drive, candidate, parentId)) {
    candidate = `${baseFileName} (${suffix})${extension}`;
    suffix += 1;
  }

  return candidate;
}

/**
 * Markdown 파일을 업로드하되, 같은 이름의 파일이 이미 있으면 절대 덮어쓰지 않고
 * 자동으로 다른 파일명(" (2)", " (3)" 등)을 찾아 새 파일로 저장한다.
 * (uploadMarkdownFile의 "건너뛰기" 정책과 달리, 이 함수는 항상 새 파일을 만든다.)
 */
export async function uploadUniqueMarkdownFile(
  drive: drive_v3.Drive,
  parentId: string,
  baseFileName: string,
  content: string,
  extension = ".md"
): Promise<{ status: "created" | "error"; fileName: string; message: string }> {
  try {
    const fileName = await findAvailableFileName(
      drive,
      parentId,
      baseFileName,
      extension
    );

    await drive.files.create({
      requestBody: {
        name: fileName,
        parents: [parentId],
        mimeType: "text/markdown",
      },
      media: {
        mimeType: "text/markdown",
        body: content,
      },
      fields: "id",
    });

    return {
      status: "created",
      fileName,
      message: `Google Drive "AI 초안" 폴더에 "${fileName}"로 저장했습니다.`,
    };
  } catch (err) {
    return {
      status: "error",
      fileName: `${baseFileName}${extension}`,
      message: `Drive 저장에 실패했습니다: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}
