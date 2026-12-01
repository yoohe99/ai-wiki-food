import WriteForm from "@/app/write/WriteForm";
import type { PickerMaterial } from "@/components/MaterialPicker";
import { getGeminiEnv } from "@/lib/ai/env";
import { isReadOnlyDemo } from "@/lib/demoMode";
import { hasAnalyzableContent } from "@/lib/ai/analysis/service";
import { MATERIAL_TYPE_LABEL } from "@/lib/materials";
import { getStore } from "@/lib/storage";
import { requireAi } from "@/lib/auth/dal";

// 서버에 설정된 API 키 여부와 최신 프로젝트 목록을 매 요청마다 확인해야 하므로
// 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

export default async function WritePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAi(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const params = await searchParams;
  const aiConnected = !!getGeminiEnv();
  const store = getStore();
  const [projectList, materialList] = await Promise.all([
    store.listProjects(),
    store.listAllMaterials(),
  ]);
  const projects = projectList.map((project) => ({
    id: project.id,
    name: project.name,
  }));

  // 자료 선택 영역에 필요한 값만 넘긴다(검색은 Library와 같은 항목으로 한다).
  const materials: PickerMaterial[] = materialList.map((m) => ({
    id: m.id,
    projectId: m.projectId,
    title: m.title,
    authors: m.authors,
    year: m.year,
    typeLabel: m.materialType ? MATERIAL_TYPE_LABEL[m.materialType] : "",
    keywords: m.keywords,
    tags: m.tags,
    abstract: m.abstract,
    journalName: m.journalName,
    publisher: m.publisher,
    doi: m.doi,
    hasContent: hasAnalyzableContent(m),
  }));

  // ?project=프로젝트id 로 들어오면 그 프로젝트 자료를 먼저 보여 준다.
  const requestedProject = typeof params.project === "string" ? params.project : "";
  const initialProjectId = projects.some((p) => p.id === requestedProject)
    ? requestedProject
    : "";

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-page-title">AI 글쓰기</h1>
        <p className="mt-1 text-sm text-slate-600">
          연구 주제, 작성할 글의 종류, 핵심 내용을 입력하면 AI가 초안을
          작성합니다. 연구 자료를 선택하면 그 자료만 근거로 쓰고 문장마다
          출처를 표시합니다.
        </p>
      </div>

      {aiConnected ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          AI 글쓰기 기능이 연결되어 있습니다. 생성된 초안은 참고용이며,
          인용·출처·통계는 반드시 직접 확인한 뒤 사용하세요.
        </div>
      ) : (
        <div className="rounded-lg border border-navy-200 bg-navy-50 px-4 py-3 text-sm text-navy-900">
          {isReadOnlyDemo() ? (
            "읽기 전용 시연판에서는 새 AI 초안을 생성하지 않습니다. 연구 자료 선택과 화면 구성은 그대로 확인할 수 있습니다."
          ) : (
            <>
              현재 실제 AI 글 생성 기능은 연결되어 있지 않습니다. 서버에{" "}
              <code>GEMINI_API_KEY</code> 환경변수를 설정하면 실제 AI가 초안을
              작성합니다.
            </>
          )}
        </div>
      )}

      <WriteForm
        projects={projects}
        materials={materials}
        initialProjectId={initialProjectId}
      />
    </div>
  );
}
