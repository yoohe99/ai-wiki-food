"use server";
// JSON → Supabase 데이터 이전 Server Action(미리보기·실행·검증).
// - 최초 관리자(INITIAL_ADMIN_EMAIL과 같은 Google 계정)로 로그인한 상태에서만 동작한다.
// - 관리자 로그인 세션으로 Supabase에 연결하므로 모든 쓰기가 RLS·크기 한도 트리거를 그대로 거친다(Service Role Key 없음).
// - 원본 data/db.json은 읽기만 한다. 시연판(demo-data)은 대상이 아니다.
import { getCurrentUser } from "@/lib/auth/dal";
import { isSupabaseAuth } from "@/lib/auth/mode";
import { ADMIN_ONLY_MESSAGE, LOGIN_REQUIRED_MESSAGE } from "@/lib/auth/messages";
import { normalizeEmail } from "@/lib/auth/policy";
import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { validateSource } from "@/lib/migration/plan";
import {
  executeMigration,
  previewMigration,
  supabaseMigrationDb,
  verifyMigration,
  type MigrationDb,
} from "@/lib/migration/service";
import { readMigrationSource, type MigrationSource } from "@/lib/migration/source";
import type { MigrationActionState, MigrationSourceInfo } from "@/lib/migration/state";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Gate = { error: string } | { db: MigrationDb; ownerId: string; source: MigrationSource };

async function openMigration(): Promise<Gate> {
  if (isReadOnlyDemo()) return { error: READ_ONLY_MESSAGE };
  if (!isSupabaseAuth() || !getSupabaseEnv()) {
    return { error: "데이터 이전은 로그인 모드(AUTH_MODE=supabase)에서만 사용할 수 있습니다." };
  }
  const user = await getCurrentUser();
  if (!user) return { error: LOGIN_REQUIRED_MESSAGE };
  if (user.role !== "admin") return { error: ADMIN_ONLY_MESSAGE };
  const initial = normalizeEmail(process.env.INITIAL_ADMIN_EMAIL);
  if (!initial || normalizeEmail(user.email) !== initial) {
    return {
      error: "논문·AI 분석의 소유자를 최초 관리자로 지정해야 하므로, 최초 관리자(INITIAL_ADMIN_EMAIL) 계정으로 로그인해야 합니다.",
    };
  }
  const read = await readMigrationSource();
  if ("error" in read) return { error: read.error };
  const client = await createSupabaseServerClient();
  return { db: supabaseMigrationDb(client, user.id), ownerId: user.id, source: read.source };
}

const info = (s: MigrationSource): MigrationSourceInfo => ({ sha256: s.sha256, bytes: s.bytes, modifiedAt: s.modifiedAt });

const failMessage = (err: unknown) =>
  err instanceof Error && err.name === "MigrationDbError" ? err.message : "DB를 확인하는 중 오류가 발생했습니다. 잠시 후 다시 시도하세요.";

/** 미리보기: DB를 바꾸지 않는다. */
export async function previewMigrationAction(): Promise<MigrationActionState> {
  const gate = await openMigration();
  if ("error" in gate) return { status: "error", message: gate.error };
  try {
    const issues = validateSource(gate.source.db, gate.source.rawText);
    const reports = await previewMigration(gate.db, gate.source.db);
    return { status: "preview", source: info(gate.source), reports, issues, canExecute: issues.length === 0 };
  } catch (err) {
    return { status: "error", message: failMessage(err) };
  }
}

/** 실행: 미리보기 때와 원본이 같고, 확인란에 동의했을 때만 DB에 없는 기록을 넣은 뒤 바로 검증한다. */
export async function executeMigrationAction(
  _prev: MigrationActionState,
  formData: FormData
): Promise<MigrationActionState> {
  const gate = await openMigration();
  if ("error" in gate) return { status: "error", message: gate.error };
  if (formData.get("confirm") !== "yes") {
    return { status: "error", message: "실행 전 확인란에 체크하세요." };
  }
  if (String(formData.get("sourceHash") ?? "") !== gate.source.sha256) {
    return { status: "error", message: "미리보기 이후 원본 data/db.json이 바뀌었습니다. 미리보기를 다시 실행하세요." };
  }
  const issues = validateSource(gate.source.db, gate.source.rawText);
  if (issues.length > 0) {
    return { status: "error", message: `원본에 문제 ${issues.length}건이 있어 실행하지 않았습니다. 미리보기에서 확인하세요.` };
  }
  try {
    const result = await executeMigration(gate.db, gate.source.db, gate.ownerId);
    const verify = result.failed ? undefined : await verifyMigration(gate.db, gate.source.db);
    return {
      status: "executed",
      source: info(gate.source),
      reports: result.reports,
      failed: result.failed && { label: result.failed.label, message: result.failed.message },
      verify,
      allVerified: !!verify && verify.every((v) => v.ok),
    };
  } catch (err) {
    return { status: "error", message: failMessage(err) };
  }
}

/** 검증: 원본 레코드마다 DB에 있는지와 내용 지문(해시)이 같은지 비교한다. DB를 바꾸지 않는다. */
export async function verifyMigrationAction(): Promise<MigrationActionState> {
  const gate = await openMigration();
  if ("error" in gate) return { status: "error", message: gate.error };
  try {
    const verify = await verifyMigration(gate.db, gate.source.db);
    return { status: "verified", source: info(gate.source), verify, allVerified: verify.every((v) => v.ok) };
  } catch (err) {
    return { status: "error", message: failMessage(err) };
  }
}
