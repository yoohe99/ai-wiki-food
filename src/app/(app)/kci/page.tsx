import KciSearch from "@/components/KciSearch";
import { isKciConfigured } from "@/lib/kci/client";
import { isReadOnlyDemo } from "@/lib/demoMode";
import { getStore } from "@/lib/storage";
import { requireAdmin } from "@/lib/auth/dal";

// 서버의 KCI_API_KEY 설정 여부(값은 읽어 보내지 않음)와 최신 프로젝트 목록을 매 요청마다 확인한다.
export const dynamic = "force-dynamic";

export default async function KciPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const params = await searchParams;
  const projects = (await getStore().listProjects()).map((p) => ({ id: p.id, name: p.name }));
  const requested = typeof params.project === "string" ? params.project : "";
  const initialProjectId = projects.some((p) => p.id === requested) ? requested : "";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-page-title">KCI 논문 검색</h1>
        <p className="mt-1 text-sm text-slate-600">
          KCI(한국학술지인용색인)에서 학술논문을 검색하고, 고른 논문을 Library에 등록합니다. 서지정보는 KCI가 제공한 값만
          쓰며 AI가 채우거나 추측하지 않습니다.
        </p>
      </div>
      <KciSearch
        projects={projects}
        configured={isKciConfigured()}
        initialProjectId={initialProjectId}
        readOnlyDemo={isReadOnlyDemo()}
      />
    </div>
  );
}
