// 이전 원본(data/db.json)을 읽기 전용으로 연다. 이 파일은 쓰기·이름 바꾸기·삭제를 하지 않는다.
// 시연판의 demo-data/db.json은 대상이 아니다(항상 원본 data/db.json만 읽음).
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { toSourceDb, type SourceDb } from "@/lib/migration/plan";

export interface MigrationSource {
  db: SourceDb;
  rawText: string;
  sha256: string; // 원본 파일 전체 지문(앞 16자). 미리보기와 실행 사이에 파일이 바뀌었는지 확인용
  bytes: number;
  modifiedAt: string;
}

export function sourceFilePath(): string {
  return path.join(process.cwd(), "data", "db.json");
}

/** 원본이 없거나 깨졌으면 null과 이유를 돌려준다(예: Vercel 배포본에는 data/가 없음). */
export async function readMigrationSource(): Promise<{ source: MigrationSource } | { error: string }> {
  const file = sourceFilePath();
  let rawText: string;
  let modifiedAt: string;
  try {
    rawText = await readFile(file, "utf-8");
    modifiedAt = (await stat(file)).mtime.toISOString();
  } catch {
    return { error: "원본 data/db.json을 찾을 수 없습니다. 로컬 개발 서버(프로젝트 폴더)에서 실행하세요." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { error: "원본 data/db.json을 JSON으로 읽을 수 없습니다. 파일을 직접 확인하세요." };
  }
  return {
    source: {
      db: toSourceDb(parsed),
      rawText,
      sha256: createHash("sha256").update(rawText).digest("hex").slice(0, 16),
      bytes: Buffer.byteLength(rawText, "utf8"),
      modifiedAt,
    },
  };
}
