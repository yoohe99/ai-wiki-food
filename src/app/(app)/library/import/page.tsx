import Link from "next/link";
import MaterialImport from "@/components/MaterialImport";
import { getStore } from "@/lib/storage";
import { requireAdmin } from "@/lib/auth/dal";

// 최신 프로젝트 목록을 매 요청마다 읽는다.
export const dynamic = "force-dynamic";

export default async function LibraryImportPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string | string[] }>;
}) {
  await requireAdmin(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const params = await searchParams;
  const projects = await getStore().listProjects();
  const requested = typeof params.project === "string" ? params.project : "";
  const initialProjectId = projects.some((p) => p.id === requested) ? requested : "";

  if (projects.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <p className="text-slate-600">자료를 넣을 연구 프로젝트가 없습니다.</p>
        <Link
          href="/projects/new"
          className="mt-4 inline-block rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-600"
        >
          새 프로젝트 만들기
        </Link>
      </div>
    );
  }

  return (
    <MaterialImport
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      initialProjectId={initialProjectId}
    />
  );
}
