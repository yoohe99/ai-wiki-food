// JSON → Supabase 데이터 이전 절차(미리보기·실행·검증).
// DB 접근은 MigrationDb 한 곳으로 모아 두어, 실제로는 관리자 로그인 세션의 Supabase 연결(RLS 적용)을 쓰고
// 시험에서는 가짜를 넣는다. Service Role Key는 쓰지 않는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MIGRATION_ORDER,
  TABLE_LABELS,
  buildRow,
  recordHash,
  sourceKey,
  sourceRecords,
  type MigrationTable,
  type SourceDb,
} from "@/lib/migration/plan";

export interface MigrationDb {
  /** 원본 키(논문은 projectId, 나머지는 id)로 이미 DB에 있는 행의 data를 찾는다. */
  existing(table: MigrationTable, keys: string[]): Promise<Map<string, unknown>>;
  /** 여러 행을 요청 한 번으로 넣는다(전부 들어가거나 하나도 들어가지 않음). */
  insert(table: MigrationTable, rows: Record<string, unknown>[]): Promise<void>;
}

export class MigrationDbError extends Error {
  readonly code: string;
  constructor(code: string | undefined) {
    super(dbErrorMessage(code));
    this.name = "MigrationDbError";
    this.code = code ?? "unknown";
  }
}

/** DB 오류 코드 → 안내 문구(내부 오류 원문은 보여 주지 않음). */
export function dbErrorMessage(code: string | undefined): string {
  switch (code) {
    case "42501":
      return "권한이 없습니다(관리자 로그인 상태와 최초 관리자 계정인지 확인하세요).";
    case "23505":
      return "이미 같은 ID가 있습니다. 미리보기를 다시 실행하세요.";
    case "23503":
      return "연결된 프로젝트가 DB에 없습니다. 프로젝트부터 이전되었는지 확인하세요.";
    case "54000":
      return "기록 크기 또는 개수가 DB 한도를 넘었습니다.";
    case "53100":
      return "DB 저장 공간이 운영 기준(300MB)에 도달해 저장이 막혔습니다.";
    case "23514":
      return "DB 형식 조건(길이·값)을 통과하지 못한 기록이 있습니다.";
    case "P0002":
      return "서비스 설정(app_settings)이 없습니다. set_initial_admin.sql을 먼저 실행하세요.";
    default:
      return `DB 처리 중 오류가 발생했습니다(코드 ${code ?? "알 수 없음"}).`;
  }
}

const ID_CHUNK = 50; // URL 길이를 넘지 않도록 id 목록을 나눠 조회

/** 관리자 로그인 세션의 Supabase 연결로 만든 MigrationDb. */
export function supabaseMigrationDb(client: SupabaseClient, ownerId: string): MigrationDb {
  return {
    async existing(table, keys) {
      const found = new Map<string, unknown>();
      if (keys.length === 0) return found;
      if (table === "theses") {
        // 논문은 "최초 관리자 본인 + 프로젝트"가 같은 행이 같은 논문이다(사용자별 1편).
        const { data, error } = await client.from("theses").select("project_id, data").eq("owner_id", ownerId);
        if (error) throw new MigrationDbError(error.code);
        for (const row of (data ?? []) as { project_id: string; data: unknown }[]) {
          if (keys.includes(row.project_id)) found.set(row.project_id, row.data);
        }
        return found;
      }
      for (let i = 0; i < keys.length; i += ID_CHUNK) {
        const chunk = keys.slice(i, i + ID_CHUNK);
        const { data, error } = await client.from(table).select("id, data").in("id", chunk);
        if (error) throw new MigrationDbError(error.code);
        for (const row of (data ?? []) as { id: string; data: unknown }[]) found.set(row.id, row.data);
      }
      return found;
    },
    async insert(table, rows) {
      if (rows.length === 0) return;
      const { error } = await client.from(table).insert(rows);
      if (error) throw new MigrationDbError(error.code);
    },
  };
}

export interface TableReport {
  table: MigrationTable;
  label: string;
  source: number; // 원본 건수
  existingSame: number; // DB에 이미 있고 내용도 같음(건너뜀)
  existingDifferent: number; // DB에 이미 있지만 내용이 다름(덮어쓰지 않음)
  differentKeys: string[]; // 위 항목의 키(최대 10개)
  toInsert: number; // 새로 넣을 건수
  inserted?: number; // 실행 결과: 실제로 넣은 건수
}

async function compare(db: MigrationDb, src: SourceDb, table: MigrationTable) {
  const records = sourceRecords(src, table);
  const keys = records.map((r) => sourceKey(table, r));
  const existing = await db.existing(table, keys);
  const missing = records.filter((r) => !existing.has(sourceKey(table, r)));
  const different = records.filter((r) => {
    const key = sourceKey(table, r);
    return existing.has(key) && recordHash(existing.get(key)) !== recordHash(r);
  });
  return { records, existing, missing, different };
}

function report(table: MigrationTable, c: Awaited<ReturnType<typeof compare>>): TableReport {
  return {
    table,
    label: TABLE_LABELS[table],
    source: c.records.length,
    existingSame: c.records.length - c.missing.length - c.different.length,
    existingDifferent: c.different.length,
    differentKeys: c.different.slice(0, 10).map((r) => sourceKey(table, r)),
    toInsert: c.missing.length,
  };
}

/** 미리보기: DB를 바꾸지 않고 표마다 건너뛸 것·넣을 것·내용이 다른 것을 센다. */
export async function previewMigration(db: MigrationDb, src: SourceDb): Promise<TableReport[]> {
  const reports: TableReport[] = [];
  for (const table of MIGRATION_ORDER) reports.push(report(table, await compare(db, src, table)));
  return reports;
}

export interface ExecuteResult {
  reports: TableReport[];
  failed?: { table: MigrationTable; label: string; message: string };
}

/**
 * 실행: 정해진 순서대로 DB에 없는 기록만 넣는다. 이미 있는 ID는 건드리지 않는다(내용이 달라도 덮어쓰지 않음).
 * 표 하나는 요청 한 번으로 넣으므로 표 단위로 전부 들어가거나 하나도 들어가지 않는다.
 * 중간 표에서 실패하면 거기서 멈춘다. 다시 실행하면 이미 들어간 것은 건너뛰고 이어서 넣는다.
 */
export async function executeMigration(db: MigrationDb, src: SourceDb, ownerId: string): Promise<ExecuteResult> {
  const reports: TableReport[] = [];
  for (const table of MIGRATION_ORDER) {
    try {
      const c = await compare(db, src, table);
      const r = report(table, c);
      await db.insert(table, c.missing.map((record) => buildRow(table, record, ownerId)));
      reports.push({ ...r, inserted: c.missing.length });
    } catch (err) {
      const message = err instanceof MigrationDbError ? err.message : "알 수 없는 오류로 이 단계에서 멈췄습니다.";
      return { reports, failed: { table, label: TABLE_LABELS[table], message } };
    }
  }
  return { reports };
}

export interface VerifyReport {
  table: MigrationTable;
  label: string;
  source: number;
  found: number; // DB에서 찾은 건수
  matched: number; // 내용 지문까지 같은 건수
  missingKeys: string[]; // DB에 없는 키(최대 10개)
  mismatchedKeys: string[]; // 내용이 다른 키(최대 10개)
  ok: boolean;
}

/** 검증: 원본 레코드마다 DB에 있는지, 레코드별 내용 지문(해시)이 같은지 비교한다. */
export async function verifyMigration(db: MigrationDb, src: SourceDb): Promise<VerifyReport[]> {
  const out: VerifyReport[] = [];
  for (const table of MIGRATION_ORDER) {
    const c = await compare(db, src, table);
    const found = c.records.length - c.missing.length;
    out.push({
      table,
      label: TABLE_LABELS[table],
      source: c.records.length,
      found,
      matched: found - c.different.length,
      missingKeys: c.missing.slice(0, 10).map((r) => sourceKey(table, r)),
      mismatchedKeys: c.different.slice(0, 10).map((r) => sourceKey(table, r)),
      ok: c.missing.length === 0 && c.different.length === 0,
    });
  }
  return out;
}
