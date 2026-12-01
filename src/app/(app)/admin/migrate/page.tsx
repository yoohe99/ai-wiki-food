import MigrationPanel from "@/components/MigrationPanel";
import { requireAdmin } from "@/lib/auth/dal";
import { getStorageBackend, isSupabaseAuth } from "@/lib/auth/mode";
import { normalizeEmail } from "@/lib/auth/policy";
import { isReadOnlyDemo } from "@/lib/demoMode";

export const dynamic = "force-dynamic";

export default async function MigratePage() {
  if (isReadOnlyDemo() || !isSupabaseAuth()) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-700">
        <h1 className="text-xl font-bold text-slate-900">데이터 이전</h1>
        <p className="mt-2">
          JSON → Supabase 데이터 이전은 로그인 모드(AUTH_MODE=supabase)의 로컬 개발 서버에서만 사용할 수 있습니다.
        </p>
      </div>
    );
  }
  const user = await requireAdmin();
  const initial = normalizeEmail(process.env.INITIAL_ADMIN_EMAIL);
  const isInitialAdmin = !!initial && normalizeEmail(user.email) === initial;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-page-title">데이터 이전(JSON → Supabase)</h1>
        <p className="mt-1 text-sm text-slate-600">
          로컬 data/db.json의 프로젝트·연구 자료·생성 이력·논문·AI 분석을 Supabase DB로 옮깁니다. 원본 파일은 읽기만 하고 바꾸지
          않습니다. 이미 DB에 있는 ID는 건너뛰므로 여러 번 실행해도 중복되지 않습니다.
        </p>
        <p className="mt-2 text-xs text-slate-500">
          현재 화면이 읽는 저장소: <strong>{getStorageBackend() === "supabase" ? "Supabase" : "로컬 JSON"}</strong> · 이전 후에도
          STORAGE_BACKEND를 바꾸기 전까지 화면은 로컬 JSON을 그대로 씁니다.
        </p>
      </div>
      {!isInitialAdmin && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          논문·AI 분석의 소유자를 최초 관리자로 지정해야 하므로, 최초 관리자(INITIAL_ADMIN_EMAIL) 계정으로 로그인해야 이전할 수
          있습니다.
        </div>
      )}
      <MigrationPanel />
    </div>
  );
}
