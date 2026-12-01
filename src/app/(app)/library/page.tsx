import LibraryBrowser, {
  type LibraryItem,
} from "@/components/LibraryBrowser";
import NoticeBanner from "@/components/NoticeBanner";
import { getStore } from "@/lib/storage";
import { requireUser } from "@/lib/auth/dal";

// 모든 프로젝트의 최신 자료를 매 요청마다 읽어야 하므로 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const params = await searchParams;
  const store = getStore();
  const [projects, materials] = await Promise.all([
    store.listProjects(),
    store.listAllMaterials(),
  ]);

  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  const items: LibraryItem[] = materials.map((material) => ({
    ...material,
    // 프로젝트가 없는 자료는 수정 화면을 열 수 없으므로 null로 표시한다.
    projectName: projectNames.get(material.projectId) ?? null,
  }));

  // 검색·필터 조건은 주소(?q=...&type=...)에 담겨 있어 수정·삭제 후 돌아와도 유지된다.
  const initialQuery: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string" && key !== "notice") {
      initialQuery[key] = value;
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <NoticeBanner code={params.notice} />
      <LibraryBrowser
        items={items}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        initialQuery={initialQuery}
      />
    </div>
  );
}
