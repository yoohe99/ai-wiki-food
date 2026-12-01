import TimelineBrowser, {
  type TimelineItem,
} from "@/components/TimelineBrowser";
import { getStore } from "@/lib/storage";
import { requireUser } from "@/lib/auth/dal";

// 저장된 최신 자료로 매 요청마다 타임라인을 다시 그린다.
export const dynamic = "force-dynamic";

export default async function TimelinePage() {
  await requireUser(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const store = getStore();
  const [projects, materials] = await Promise.all([
    store.listProjects(),
    store.listAllMaterials(),
  ]);

  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  // 타임라인에 필요한 항목만 넘긴다(본문 발췌 등 긴 글은 화면에 쓰지 않음).
  const items: TimelineItem[] = materials.map((m) => ({
    id: m.id,
    projectId: m.projectId,
    projectName: projectNames.get(m.projectId) ?? null,
    title: m.title,
    authors: m.authors,
    year: m.year,
    materialType: m.materialType,
    relevance: m.relevance,
    status: m.status,
    createdAt: m.createdAt,
  }));

  return (
    <TimelineBrowser
      items={items}
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
    />
  );
}
