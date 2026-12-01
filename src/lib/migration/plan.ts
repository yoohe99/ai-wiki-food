// JSON → Supabase 데이터 이전: 원본 검사·행 만들기·내용 지문(해시). Next.js·DB에 의존하지 않는 순수 함수.
// 원칙
// - 원본 레코드는 고치지 않고 그대로 data(jsonb) 칸에 넣는다(정규화·기본값 채우기 없음).
// - 기존 ID와 생성일을 그대로 쓴다(created_at·updated_at·attempted_at 칸도 원본 날짜로 채움).
// - 논문·AI 분석의 소유자는 이전을 실행하는 최초 관리자(owner_id). DB 트리거도 본인으로 강제한다.
import { createHash } from "node:crypto";

export type MigrationTable = "projects" | "materials" | "provisioning_log" | "theses" | "ai_analyses";

/** 이전 순서(외래키 순서와 같음): 프로젝트 → 자료 → 생성 이력 → 논문 → AI 분석 */
export const MIGRATION_ORDER: MigrationTable[] = ["projects", "materials", "provisioning_log", "theses", "ai_analyses"];

export const TABLE_LABELS: Record<MigrationTable, string> = {
  projects: "프로젝트",
  materials: "연구 자료",
  provisioning_log: "생성 이력",
  theses: "논문",
  ai_analyses: "AI 분석",
};

/** DB 트리거의 1건 크기 한도(바이트, 0001 app_settings 기본값과 같음). */
export const SIZE_LIMITS: Record<MigrationTable, number> = {
  projects: 16384,
  materials: 65536,
  provisioning_log: 16384,
  theses: 524288,
  ai_analyses: 131072,
};

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

export interface SourceDb {
  projects: JsonObject[];
  materials: JsonObject[];
  provisioningLog: JsonObject[];
  theses: JsonObject[];
  aiAnalyses: JsonObject[];
}

/** db.json 내용을 이전용 형태로 읽는다(없는 목록은 빈 배열). 원본 객체는 바꾸지 않는다. */
export function toSourceDb(parsed: unknown): SourceDb {
  const root = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
  const list = (key: string) =>
    (Array.isArray(root[key]) ? (root[key] as unknown[]) : []).filter(
      (v): v is JsonObject => !!v && typeof v === "object" && !Array.isArray(v)
    );
  return {
    projects: list("projects"),
    materials: list("materials"),
    provisioningLog: list("provisioningLog"),
    theses: list("theses"),
    aiAnalyses: list("aiAnalyses"),
  };
}

/** 키 순서와 무관한 JSON 문자열(DB의 jsonb는 키 순서를 바꾸므로 비교 전에 맞춘다). */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(",")}}`;
}

/** 레코드 내용 지문(SHA-256 앞 16자). */
export function recordHash(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex").slice(0, 16);
}

/** jsonb를 글자로 바꿨을 때의 대략 크기(": "·", " 공백 포함 → 원본 압축 JSON보다 조금 큼). */
export function approxJsonbBytes(value: unknown): number {
  const compact = Buffer.byteLength(JSON.stringify(value), "utf8");
  const separators = (JSON.stringify(value).match(/[:,]/g) ?? []).length;
  return compact + separators;
}

const str = (v: Json | undefined): string => (typeof v === "string" ? v : "");

/** 원본 레코드의 키(표 안에서 같은 항목을 찾는 기준). 논문은 projectId, 나머지는 id. */
export function sourceKey(table: MigrationTable, record: JsonObject): string {
  return table === "theses" ? str(record.projectId) : str(record.id);
}

export function sourceRecords(db: SourceDb, table: MigrationTable): JsonObject[] {
  switch (table) {
    case "projects":
      return db.projects;
    case "materials":
      return db.materials;
    case "provisioning_log":
      return db.provisioningLog;
    case "theses":
      return db.theses;
    case "ai_analyses":
      return db.aiAnalyses;
  }
}

/** 원본을 DB 행으로 바꾼다(data는 원본 그대로). */
export function buildRow(table: MigrationTable, record: JsonObject, ownerId: string): Record<string, unknown> {
  switch (table) {
    case "projects":
      return {
        id: record.id,
        data: record,
        created_by: ownerId,
        created_at: record.createdAt,
        updated_at: str(record.updatedAt) || record.createdAt,
      };
    case "materials":
      return {
        id: record.id,
        project_id: str(record.projectId) || null,
        data: record,
        created_by: ownerId,
        created_at: record.createdAt,
        updated_at: str(record.updatedAt) || record.createdAt,
      };
    case "provisioning_log":
      return {
        id: record.id,
        project_id: str(record.projectId) || null,
        data: record,
        attempted_at: record.attemptedAt,
      };
    case "theses":
      return {
        owner_id: ownerId,
        project_id: record.projectId,
        data: record,
        created_at: record.updatedAt,
        updated_at: record.updatedAt,
      };
    case "ai_analyses":
      return {
        id: record.id,
        owner_id: ownerId,
        project_id: str(record.projectId) || null,
        kind: record.kind,
        status: record.status,
        data: record,
        created_at: record.createdAt,
        updated_at: str(record.updatedAt) || record.createdAt,
      };
  }
}

export interface SourceIssue {
  table: MigrationTable;
  key: string;
  message: string;
}

const isIsoDate = (v: Json | undefined) => typeof v === "string" && !Number.isNaN(Date.parse(v));

/** 이전을 막아야 하는 원본 문제를 찾는다(있으면 실행하지 않음). */
export function validateSource(db: SourceDb, rawText: string): SourceIssue[] {
  const issues: SourceIssue[] = [];
  if (rawText.includes("\\u0000")) {
    issues.push({ table: "materials", key: "-", message: "원본에 DB가 저장할 수 없는 글자(\\u0000)가 있습니다." });
  }
  const projectIds = new Set(db.projects.map((p) => str(p.id)));
  for (const table of MIGRATION_ORDER) {
    const seen = new Set<string>();
    for (const record of sourceRecords(db, table)) {
      const key = sourceKey(table, record);
      const add = (message: string) => issues.push({ table, key: key || "(없음)", message });
      if (!key) add(table === "theses" ? "projectId가 없습니다." : "id가 없습니다.");
      else if (key.length > 200) add("ID가 200자를 넘습니다.");
      if (key && seen.has(key)) add("같은 ID가 두 번 있습니다.");
      seen.add(key);
      const size = approxJsonbBytes(record);
      if (size > SIZE_LIMITS[table]) add(`크기(약 ${size}바이트)가 DB 한도(${SIZE_LIMITS[table]}바이트)를 넘습니다.`);
      if (table === "projects" || table === "materials" || table === "ai_analyses") {
        if (!isIsoDate(record.createdAt)) add("생성일(createdAt)이 없거나 날짜 형식이 아닙니다.");
      }
      if (table === "provisioning_log" && !isIsoDate(record.attemptedAt)) add("시도일(attemptedAt)이 없거나 날짜 형식이 아닙니다.");
      if (table === "theses" && !isIsoDate(record.updatedAt)) add("수정일(updatedAt)이 없거나 날짜 형식이 아닙니다.");
      if (table === "materials" && str(record.projectId) && !projectIds.has(str(record.projectId))) {
        add("원본에 없는 프로젝트를 가리킵니다.");
      }
      if (table === "theses" && !projectIds.has(str(record.projectId))) add("원본에 없는 프로젝트의 논문입니다.");
      if (table === "ai_analyses") {
        if (!str(record.kind) || str(record.kind).length > 50) add("분석 종류(kind)가 없거나 너무 깁니다.");
        if (!str(record.status) || str(record.status).length > 50) add("분석 상태(status)가 없거나 너무 깁니다.");
      }
    }
  }
  if (db.aiAnalyses.length > 100) {
    issues.push({ table: "ai_analyses", key: "-", message: "AI 분석이 100건을 넘어 사용자당 한도에 걸립니다." });
  }
  return issues;
}
