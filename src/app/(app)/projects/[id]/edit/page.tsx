import Link from "next/link";
import { notFound } from "next/navigation";
import ProjectEditForm from "@/components/ProjectEditForm";
import { getStore } from "@/lib/storage";
import { requireAdmin } from "@/lib/auth/dal";

// 저장된 최신 프로젝트 정보를 매 요청마다 읽어야 하므로 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

export default async function EditProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const { id } = await params;
  const project = await getStore().getProject(id);

  if (!project) {
    notFound();
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div>
        <Link
          href={`/projects/${id}`}
          className="text-sm text-navy-700 hover:underline"
        >
          ← 프로젝트로 돌아가기
        </Link>
        <h1 className="mt-2 text-page-title">
          프로젝트 수정
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          프로젝트명, 연구 주제, 설명을 수정합니다. 연구 자료와 학위논문은 그대로
          유지됩니다.
        </p>
      </div>

      <ProjectEditForm project={project} />
    </div>
  );
}
