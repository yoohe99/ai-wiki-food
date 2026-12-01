import Link from "next/link";
import { notFound } from "next/navigation";
import MaterialForm from "@/components/MaterialForm";
import { getStore } from "@/lib/storage";
import { requireAdmin } from "@/lib/auth/dal";

// 저장된 최신 자료 내용을 매 요청마다 읽어야 하므로 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

export default async function EditMaterialPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; materialId: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  await requireAdmin(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const { id, materialId } = await params;
  // 라이브러리에서 들어온 경우 저장·취소 후 라이브러리(검색 조건 포함)로 돌아간다.
  const { returnTo } = await searchParams;
  const libraryReturn =
    typeof returnTo === "string" && /^\/library(\?[^#]*)?$/.test(returnTo)
      ? returnTo
      : undefined;
  const store = getStore();
  const [project, material] = await Promise.all([
    store.getProject(id),
    store.getMaterial(materialId),
  ]);

  if (!project || !material || material.projectId !== id) {
    notFound();
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <Link
          href={libraryReturn ?? `/projects/${id}#material-${materialId}`}
          className="text-sm text-navy-700 hover:underline"
        >
          ← {libraryReturn ? "라이브러리로" : "프로젝트로"} 돌아가기
        </Link>
        <h1 className="mt-2 text-page-title">
          연구 자료 수정
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {project.name} 프로젝트의 「{material.title}」 자료를 수정합니다.{" "}
          <span className="text-rose-500">*</span> 표시는 필수 항목입니다.
        </p>
      </div>

      <MaterialForm
        projectId={id}
        material={material}
        returnTo={libraryReturn}
      />
    </div>
  );
}
