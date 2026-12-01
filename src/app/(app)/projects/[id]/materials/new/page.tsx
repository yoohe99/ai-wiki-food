import Link from "next/link";
import { notFound } from "next/navigation";
import MaterialForm from "@/components/MaterialForm";
import { getStore } from "@/lib/storage";
import { requireAdmin } from "@/lib/auth/dal";

// 존재하는 프로젝트인지 매 요청마다 확인해야 하므로 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

export default async function NewMaterialPage({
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
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <Link
          href={`/projects/${id}`}
          className="text-sm text-navy-700 hover:underline"
        >
          ← 프로젝트로 돌아가기
        </Link>
        <h1 className="mt-2 text-page-title">
          연구 자료 등록
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {project.name} 프로젝트에 논문·기사·도서 등 연구 자료를 등록합니다.{" "}
          <span className="text-rose-500">*</span> 표시는 필수 항목입니다.
        </p>
      </div>

      <MaterialForm projectId={id} />
    </div>
  );
}
