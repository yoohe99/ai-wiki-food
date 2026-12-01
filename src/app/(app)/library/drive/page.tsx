import Link from "next/link";
import DriveImportPanel from "@/components/DriveImportPanel";
import { requirePersonal } from "@/lib/auth/dal";
import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getGoogleOAuthEnv, isPerUserDriveMode, isPerUserDriveReady } from "@/lib/googleDrive/env";
import { fileTypeLabel } from "@/lib/googleDrive/importFiles";
import { DRIVE_OAUTH_ERRORS } from "@/lib/googleDrive/oauthFlow";
import { getConnectedGoogleEmail, getStoredTokens } from "@/lib/googleDrive/tokenStore";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface ImportRow {
  id: string;
  file_name: string;
  file_type: string;
  status: "done" | "duplicate" | "failed";
  error: string | null;
  material_id: string | null;
  created_at: string;
}

const STATUS_LABEL: Record<ImportRow["status"], { text: string; className: string }> = {
  done: { text: "완료", className: "text-emerald-700" },
  duplicate: { text: "중복", className: "text-amber-700" },
  failed: { text: "실패", className: "text-rose-700" },
};

function notReadyMessage(): string | null {
  if (isReadOnlyDemo()) return READ_ONLY_MESSAGE;
  if (!isPerUserDriveMode()) {
    return "Google Drive 가져오기는 로그인 모드(AUTH_MODE=supabase)에서만 사용할 수 있습니다. 로컬 모드에서는 설정 › Google Drive의 내보내기 기능을 사용하세요.";
  }
  if (!isPerUserDriveReady()) {
    return "서버 설정이 준비되지 않았습니다(STORAGE_BACKEND=supabase, DRIVE_TOKEN_ENC_KEY 필요). 관리자에게 문의하세요.";
  }
  if (!getGoogleOAuthEnv()) return "서버에 Google OAuth 환경변수가 설정되어 있지 않습니다.";
  return null;
}

export default async function LibraryDrivePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; connected?: string }>;
}) {
  const user = await requirePersonal();
  const { error, connected: justConnected } = await searchParams;
  const blocked = notReadyMessage();

  let connected = false;
  let email: string | null = null;
  let imports: ImportRow[] = [];
  if (!blocked) {
    const tokens = await getStoredTokens();
    connected = !!tokens?.refresh_token;
    email = connected ? await getConnectedGoogleEmail() : null;
    const db = await createSupabaseServerClient();
    const { data } = await db
      .from("drive_imports")
      .select("id, file_name, file_type, status, error, material_id, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30);
    imports = (data ?? []) as ImportRow[];
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href="/library" className="text-sm text-slate-500 hover:text-[#172b4d]">
          ← 라이브러리
        </Link>
        <h1 className="text-page-title">Google Drive에서 가져오기</h1>
        <p className="text-sm text-slate-600">
          내 Google Drive의 PDF·DOCX·DOC·HWPX 파일을 골라 AI-WIKI 라이브러리에 등록합니다. 가져온 자료는 나와 관리자만 볼 수
          있는 개인 자료로 저장됩니다.
        </p>
      </div>

      {error && DRIVE_OAUTH_ERRORS[error] && (
        <p role="alert" className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {DRIVE_OAUTH_ERRORS[error]}
        </p>
      )}
      {justConnected === "1" && connected && (
        <p role="status" className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-[#172b4d]">
          Google Drive를 연결했습니다. 이제 파일을 골라 가져올 수 있습니다.
        </p>
      )}

      <DriveImportPanel connected={connected} email={email} ready={!blocked} notReadyMessage={blocked} />

      {imports.length > 0 && (
        <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-[#172b4d]">최근 가져오기 기록</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">파일명</th>
                  <th className="py-2 pr-3 font-medium">형식</th>
                  <th className="py-2 pr-3 font-medium">일시</th>
                  <th className="py-2 pr-3 font-medium">상태</th>
                  <th className="py-2 font-medium">원본</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {imports.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="max-w-[260px] break-words py-2.5 pr-3 text-slate-800">{row.file_name}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{row.file_type === "unknown" ? "-" : fileTypeLabel(row.file_type)}</td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {new Date(row.created_at).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td className={`py-2.5 pr-3 ${STATUS_LABEL[row.status].className}`}>
                      {STATUS_LABEL[row.status].text}
                      {row.error && row.status !== "done" && <span className="block text-xs text-slate-500">{row.error}</span>}
                    </td>
                    <td className="py-2.5">
                      {row.status === "done" ? (
                        <a href={`/api/library/drive-files/${row.id}`} target="_blank" rel="noopener noreferrer" className="text-[#172b4d] underline">
                          파일 열기
                        </a>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
