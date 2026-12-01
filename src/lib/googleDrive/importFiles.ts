import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { drive_v3 } from "googleapis";
import { newMaterial } from "@/lib/storage/records";

// Google Drive 파일 1건을 AI-WIKI 자료실로 가져온다(서버 전용).
// - drive.file 권한이므로 사용자가 Picker에서 고른 파일(또는 앱이 만든 파일)만 접근할 수 있다.
//   폴더를 골랐다고 그 안의 파일을 읽을 수 있다고 가정하지 않는다 — 파일마다 Picker 선택이 필요하다.
// - 순서: 메타데이터 확인 → 중복 확인 → 다운로드(20MB 이하) → 형식 서명 확인 → Storage 복사 → 자료 등록 → 기록.
//   중간에 실패하면 앞에서 만든 Storage 파일·자료를 지워 되돌린다. Drive 원본은 읽기만 한다.
// - 모든 DB·Storage 호출은 로그인 사용자 세션(RLS 적용)으로 한다. Service Role Key를 쓰지 않는다.

export const DRIVE_IMPORT_BUCKET = "library-files";
export const DRIVE_IMPORT_MAX_BYTES = 20 * 1024 * 1024;

export type DriveFileType = "pdf" | "docx" | "doc" | "hwpx";

const TYPE_INFO: Record<DriveFileType, { mime: string; label: string }> = {
  pdf: { mime: "application/pdf", label: "PDF" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", label: "DOCX" },
  doc: { mime: "application/msword", label: "DOC" },
  hwpx: { mime: "application/vnd.hancom.hwpx", label: "HWPX" },
};

/** Picker에서 보여 줄 형식(HWPX는 Drive가 여러 MIME으로 표시할 수 있어 함께 넣는다). */
export const PICKER_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "application/vnd.hancom.hwpx",
  "application/haansofthwpx",
  "application/hwp+zip",
  "application/x-hwpx",
];

export function fileTypeLabel(type: string): string {
  return TYPE_INFO[type as DriveFileType]?.label ?? type.toUpperCase();
}

/** 파일명 확장자 우선, 없으면 MIME으로 형식을 정한다. 지원하지 않으면 null. */
export function detectFileType(name: string, mimeType: string): DriveFileType | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if (ext === "pdf" || ext === "docx" || ext === "doc" || ext === "hwpx") return ext;
  if (mimeType === "application/pdf") return "pdf";
  if (mimeType === TYPE_INFO.docx.mime) return "docx";
  if (mimeType === "application/msword") return "doc";
  if (/hwpx|hwp\+zip/.test(mimeType)) return "hwpx";
  return null;
}

/** 파일 앞부분 서명이 형식과 맞는지(확장자만 바꾼 파일 차단). */
export function matchesSignature(type: DriveFileType, bytes: Uint8Array): boolean {
  const starts = (sig: number[]) => sig.every((b, i) => bytes[i] === b);
  switch (type) {
    case "pdf":
      return starts([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    case "docx":
    case "hwpx":
      return starts([0x50, 0x4b, 0x03, 0x04]); // ZIP
    case "doc":
      return starts([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); // OLE
  }
}

export function isValidDriveFileId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{10,200}$/.test(value);
}

export type DriveImportOutcome =
  | { status: "done"; fileId: string; fileName: string; fileType: string; materialId: string; title: string; note?: string }
  | { status: "duplicate"; fileId: string; fileName: string; message: string; materialId?: string | null }
  | { status: "failed"; fileId: string; fileName: string; message: string };

interface ImportContext {
  drive: drive_v3.Drive;
  db: SupabaseClient;
  userId: string;
}

function titleFromFileName(name: string): string {
  const base = name.replace(/\.[A-Za-z0-9]+$/, "").replace(/[_]+/g, " ").trim();
  return (base || name).slice(0, 300);
}

function driveErrorStatus(err: unknown): number | null {
  const e = err as { code?: unknown; status?: unknown; response?: { status?: unknown } };
  const v = e?.response?.status ?? e?.status ?? e?.code;
  return typeof v === "number" ? v : null;
}

async function recordAttempt(
  ctx: ImportContext,
  row: {
    id?: string;
    drive_file_id: string;
    file_name: string;
    file_type: string;
    mime_type?: string;
    size_bytes?: number | null;
    md5_checksum?: string | null;
    sha256?: string | null;
    storage_path?: string | null;
    material_id?: string | null;
    status: "done" | "duplicate" | "failed";
    error?: string | null;
  }
) {
  return ctx.db.from("drive_imports").insert({
    ...row,
    user_id: ctx.userId,
    file_name: row.file_name.slice(0, 500),
    error: row.error ? row.error.slice(0, 500) : null,
  });
}

async function findDoneImport(ctx: ImportContext, column: "drive_file_id" | "md5_checksum" | "sha256", value: string) {
  const { data } = await ctx.db
    .from("drive_imports")
    .select("material_id, file_name")
    .eq("user_id", ctx.userId)
    .eq("status", "done")
    .eq(column, value)
    .limit(1)
    .maybeSingle();
  return data as { material_id: string | null; file_name: string } | null;
}

export async function importDriveFile(ctx: ImportContext, fileId: string): Promise<DriveImportOutcome> {
  // 1. 메타데이터(앱에 권한이 있는 파일만 응답한다)
  let meta: drive_v3.Schema$File;
  try {
    const res = await ctx.drive.files.get({
      fileId,
      fields: "id,name,mimeType,size,md5Checksum,modifiedTime,trashed",
      supportsAllDrives: true,
    });
    meta = res.data;
  } catch (err) {
    const status = driveErrorStatus(err);
    const message =
      status === 404 || status === 403
        ? "이 파일에 접근할 권한이 없습니다. Picker에서 파일을 직접 선택해 주세요."
        : status === 401
          ? "Google Drive 인증이 만료되었습니다. Drive를 다시 연결해 주세요."
          : "Google Drive에서 파일 정보를 읽지 못했습니다.";
    await recordAttempt(ctx, { drive_file_id: fileId, file_name: "(알 수 없음)", file_type: "unknown", status: "failed", error: message });
    return { status: "failed", fileId, fileName: "(알 수 없음)", message };
  }

  const fileName = meta.name || "(이름 없음)";
  const mimeType = meta.mimeType || "";
  const size = meta.size ? Number(meta.size) : null;
  const md5 = meta.md5Checksum || null;
  const fail = async (message: string, type = "unknown"): Promise<DriveImportOutcome> => {
    await recordAttempt(ctx, {
      drive_file_id: fileId, file_name: fileName, file_type: type, mime_type: mimeType, size_bytes: size,
      md5_checksum: md5, status: "failed", error: message,
    });
    return { status: "failed", fileId, fileName, message };
  };

  if (meta.trashed) return fail("휴지통에 있는 파일입니다.");
  if (mimeType === "application/vnd.google-apps.folder") return fail("폴더는 가져올 수 없습니다. 폴더 안의 파일을 선택해 주세요.");
  const type = detectFileType(fileName, mimeType);
  if (!type) return fail("지원하지 않는 형식입니다(PDF, DOCX, DOC, HWPX만 가능).");
  if (size !== null && size > DRIVE_IMPORT_MAX_BYTES) return fail("파일이 20MB를 넘어 가져올 수 없습니다.", type);
  if (size === 0) return fail("빈 파일입니다.", type);

  // 2. 중복(같은 Drive 파일, 같은 내용)
  const duplicate = async (message: string, materialId: string | null): Promise<DriveImportOutcome> => {
    await recordAttempt(ctx, {
      drive_file_id: fileId, file_name: fileName, file_type: type, mime_type: mimeType, size_bytes: size,
      md5_checksum: md5, material_id: materialId, status: "duplicate", error: message,
    });
    return { status: "duplicate", fileId, fileName, message, materialId };
  };
  const sameFile = await findDoneImport(ctx, "drive_file_id", fileId);
  if (sameFile) return duplicate("이미 가져온 파일입니다.", sameFile.material_id);
  if (md5) {
    const sameMd5 = await findDoneImport(ctx, "md5_checksum", md5);
    if (sameMd5) return duplicate(`같은 내용의 파일을 이미 가져왔습니다(${sameMd5.file_name}).`, sameMd5.material_id);
  }

  // 3. 다운로드(원본은 읽기만)
  let bytes: Buffer;
  try {
    const res = await ctx.drive.files.get(
      { fileId, alt: "media", supportsAllDrives: true },
      { responseType: "arraybuffer" }
    );
    bytes = Buffer.from(res.data as unknown as ArrayBuffer);
  } catch {
    return fail("파일을 내려받지 못했습니다. 잠시 후 다시 시도해 주세요.", type);
  }
  if (bytes.length > DRIVE_IMPORT_MAX_BYTES) return fail("파일이 20MB를 넘어 가져올 수 없습니다.", type);
  if (!matchesSignature(type, bytes)) return fail(`파일 내용이 ${fileTypeLabel(type)} 형식이 아닙니다.`, type);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const sameSha = await findDoneImport(ctx, "sha256", sha256);
  if (sameSha) return duplicate(`같은 내용의 파일을 이미 가져왔습니다(${sameSha.file_name}).`, sameSha.material_id);

  // 4. Storage 복사(비공개 버킷, 경로 두 번째 폴더 = 본인 id)
  const importId = randomUUID();
  const storagePath = `drive/${ctx.userId}/${importId}.${type}`;
  const bucket = ctx.db.storage.from(DRIVE_IMPORT_BUCKET);
  const uploaded = await bucket.upload(storagePath, bytes, { contentType: TYPE_INFO[type].mime, upsert: false });
  if (uploaded.error) return fail("파일 저장소에 복사하지 못했습니다.", type);

  // 5. 자료 등록(개인 자료: owner_id = 본인, 프로젝트 미지정)
  const title = titleFromFileName(fileName);
  const material = newMaterial("", {
    title,
    authors: "",
    year: "",
    keywords: "",
    abstract: "",
    memo: `Google Drive에서 가져온 파일: ${fileName} (${fileTypeLabel(type)})`,
    source: "Google Drive",
    tags: "google-drive",
    materialType: "other",
  });
  const inserted = await ctx.db.from("materials").insert({
    id: material.id,
    project_id: null,
    owner_id: ctx.userId,
    data: material,
    created_by: ctx.userId,
    created_at: material.createdAt,
    updated_at: material.createdAt,
  });
  if (inserted.error) {
    await bucket.remove([storagePath]);
    return fail("자료실에 등록하지 못했습니다.", type);
  }

  // 6. 성공 기록. 동시에 같은 파일을 가져온 경우(고유 조건 위반) 이번 것을 되돌린다.
  const recorded = await recordAttempt(ctx, {
    id: importId, drive_file_id: fileId, file_name: fileName, file_type: type, mime_type: mimeType,
    size_bytes: bytes.length, md5_checksum: md5, sha256, storage_path: storagePath, material_id: material.id, status: "done",
  });
  if (recorded.error) {
    await ctx.db.from("materials").delete().eq("id", material.id);
    await bucket.remove([storagePath]);
    if (recorded.error.code === "23505") return duplicate("이미 가져온 파일입니다.", null);
    return fail("가져오기 기록을 저장하지 못했습니다.", type);
  }

  // 같은 제목의 자료가 이미 있으면 알려 준다(파일이 다르면 등록은 한다).
  const { data: sameTitle } = await ctx.db
    .from("materials")
    .select("id")
    .eq("data->>title", title)
    .neq("id", material.id)
    .limit(1);
  const note = sameTitle && sameTitle.length > 0 ? "같은 제목의 자료가 자료실에 이미 있습니다. 확인해 주세요." : undefined;

  return { status: "done", fileId, fileName, fileType: type, materialId: material.id, title, note };
}
