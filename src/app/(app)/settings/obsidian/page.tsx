import ObsidianSettingsForm from "@/components/ObsidianSettingsForm";
import { getObsidianSettings } from "@/lib/obsidian/settingsStore";
import { requireAdmin } from "@/lib/auth/dal";

// 저장된 최신 경로 설정을 매 요청마다 읽어야 하므로 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

export default async function ObsidianSettingsPage() {
  await requireAdmin(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const settings = await getObsidianSettings();

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-page-title">옵시디언 연동 설정</h1>
        <p className="mt-1 text-sm text-slate-600">
          연구 프로젝트를 저장할 옵시디언 보관함(Vault) 경로를 설정합니다. 이
          경로 아래에 <code>AI-WIKI</code> 폴더가 생성되고, 프로젝트별 하위
          폴더에 자료가 저장됩니다.
        </p>
      </div>

      <div className="rounded-lg border border-navy-200 bg-navy-50 px-4 py-3 text-sm text-navy-900">
        프로젝트 상세 화면에서 &quot;옵시디언으로 내보내기&quot; 버튼을 눌러야
        실제로 파일이 저장됩니다. 이미 존재하는 파일은 덮어쓰지 않고
        보존합니다.
      </div>

      <ObsidianSettingsForm currentVaultPath={settings.vaultPath} />
    </div>
  );
}
