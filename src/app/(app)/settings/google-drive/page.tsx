import GoogleDriveConnectionPanel from "@/components/GoogleDriveConnectionPanel";
import { getGoogleOAuthEnv, isDriveDisabledByLoginMode } from "@/lib/googleDrive/env";
import { getGoogleAuthStatus } from "@/lib/googleDrive/status";
import { requireAdmin } from "@/lib/auth/dal";
import { DRIVE_OAUTH_ERRORS } from "@/lib/googleDrive/oauthFlow";

// 저장된 토큰 상태를 매 요청마다 확인해야 하므로 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

const ERROR_MESSAGES = DRIVE_OAUTH_ERRORS;

export default async function GoogleDriveSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; connected?: string }>;
}) {
  await requireAdmin(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const { error, connected } = await searchParams;
  const envConfigured = !!getGoogleOAuthEnv();
  const driveDisabled = isDriveDisabledByLoginMode();
  const status = envConfigured
    ? await getGoogleAuthStatus()
    : { connected: false as const };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-page-title">
          Google Drive 연동 설정
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          연구 프로젝트를 Google Drive의 <code>AI-WIKI</code> 폴더에 내보낼 수
          있도록 Google 계정을 연결합니다. 이 앱은 <code>drive.file</code>{" "}
          권한만 요청하므로, 앱이 직접 만든 파일/폴더에만 접근할 수 있습니다.
        </p>
      </div>

      {driveDisabled && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          로그인 모드에서는 Google Drive 연결을 사용하지 않습니다. 서비스 로그인(Supabase)과 Drive 연결은 서로 다른
          Google 앱이며, 현재 Drive 연결 정보는 사용자 구분 없이 서버에 하나만 저장되기 때문입니다. 로컬 모드에서는
          지금처럼 사용할 수 있습니다.
        </div>
      )}

      {!envConfigured && !driveDisabled && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          서버에 Google OAuth 환경변수가 설정되어 있지 않습니다. 프로젝트
          루트에 <code>.env.local</code> 파일을 만들고 (
          <code>.env.local.example</code> 참고) <code>GOOGLE_CLIENT_ID</code>,{" "}
          <code>GOOGLE_CLIENT_SECRET</code>, <code>GOOGLE_REDIRECT_URI</code>
          를 설정한 뒤 개발 서버를 다시 시작하세요.
        </div>
      )}

      {error && ERROR_MESSAGES[error] && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {ERROR_MESSAGES[error]}
        </div>
      )}

      {connected === "1" && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Google 계정이 연결되었습니다.
        </div>
      )}

      <GoogleDriveConnectionPanel status={status} envConfigured={envConfigured} />
    </div>
  );
}
