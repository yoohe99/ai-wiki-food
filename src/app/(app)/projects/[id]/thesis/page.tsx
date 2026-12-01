import Link from "next/link";
import { notFound } from "next/navigation";
import type { ThesisPickerMaterial } from "@/components/ThesisCitations";
import ThesisForm from "@/components/ThesisForm";
import { MATERIAL_TYPE_LABEL } from "@/lib/materials";
import { getStore } from "@/lib/storage";
import { requirePersonal } from "@/lib/auth/dal";

// 저장된 논문 정보를 매 요청마다 읽어야 하므로 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

export default async function ThesisPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePersonal(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const { id } = await params;
  const store = getStore();
  const project = await store.getProject(id);

  if (!project) {
    notFound();
  }

  const [thesis, materials, allMaterials, projects] = await Promise.all([
    store.getThesis(id),
    store.listMaterials(id),
    store.listAllMaterials(),
    store.listProjects(),
  ]);

  // 인용할 수 있는 Library 자료(STEP 10-8). 서지정보는 저장된 자료 그대로 쓴다.
  const libraryMaterials: ThesisPickerMaterial[] = allMaterials.map((m) => ({
    id: m.id,
    projectId: m.projectId,
    title: m.title,
    authors: m.authors,
    year: m.year,
    typeLabel: m.materialType ? MATERIAL_TYPE_LABEL[m.materialType] : "",
    materialType: m.materialType,
    keywords: m.keywords,
    tags: m.tags,
    abstract: m.abstract,
    journalName: m.journalName,
    volume: m.volume,
    issue: m.issue,
    pages: m.pages,
    doi: m.doi,
    publisher: m.publisher,
    publicationPlace: m.publicationPlace,
    url: m.url,
    source: m.source,
    hasContent: true, // 논문 인용에서는 초록 유무로 경고하지 않는다
  }));

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <Link
          href={`/projects/${id}`}
          className="text-sm text-navy-700 hover:underline"
        >
          ← 프로젝트로 돌아가기
        </Link>
        <h1 className="mt-2 text-page-title">
          학위논문 작성
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {project.name} 프로젝트의 논문 표지 정보와 장·절 본문을 입력하고
          HWPX 파일로 내려받을 수 있습니다.
        </p>
      </div>

      <ThesisForm
        projectId={id}
        initialThesis={thesis ?? null}
        defaultTitle={project.name}
        materialsCount={materials.length}
        libraryMaterials={libraryMaterials}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      />
    </div>
  );
}
