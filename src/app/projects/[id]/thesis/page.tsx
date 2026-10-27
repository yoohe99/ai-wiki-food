import Link from "next/link";
import { notFound } from "next/navigation";
import ThesisForm from "@/components/ThesisForm";
import { getStore } from "@/lib/storage";

// 저장된 논문 정보를 매 요청마다 읽어야 하므로 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

export default async function ThesisPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const store = getStore();
  const project = await store.getProject(id);

  if (!project) {
    notFound();
  }

  const [thesis, materials] = await Promise.all([
    store.getThesis(id),
    store.listMaterials(id),
  ]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <Link
          href={`/projects/${id}`}
          className="text-sm text-indigo-600 hover:underline"
        >
          ← 프로젝트로 돌아가기
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">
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
      />
    </div>
  );
}
