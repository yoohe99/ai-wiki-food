import Link from "next/link";
import { getStore } from "@/lib/storage";
import NoticeBanner from "@/components/NoticeBanner";
import { requireUser } from "@/lib/auth/dal";

// 로컬 파일에 저장된 최신 프로젝트 목록을 매 요청마다 읽어야 하므로
// 정적 프리렌더링 대신 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string | string[] }>;
}) {
  await requireUser(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const { notice } = await searchParams;
  const projects = await getStore().listProjects();

  return (
    <div className="flex flex-col gap-6">
      <NoticeBanner code={notice} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-page-title">연구 프로젝트</h1>
          <p className="mt-1 text-sm text-slate-500">
            연구 프로젝트를 생성하고 관리합니다.
          </p>
        </div>
        <Link
          href="/projects/new"
          className="rounded-lg bg-navy-900 px-4 py-2.5 text-center text-sm font-semibold text-white transition-colors hover:bg-navy-800"
        >
          + 새 프로젝트 만들기
        </Link>
      </div>

      {projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-slate-600">아직 생성된 연구 프로젝트가 없습니다.</p>
          <Link
            href="/projects/new"
            className="mt-4 inline-block rounded-lg bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800"
          >
            첫 프로젝트 만들기
          </Link>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {projects.map((project) => (
            <li key={project.id} className="relative">
              <Link
                href={`/projects/${project.id}`}
                className="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-navy-300"
              >
                <h2 className="pr-14 font-semibold text-navy-950">{project.name}</h2>
                <p className="mt-1 text-sm font-medium text-navy-700">
                  {project.topic}
                </p>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600 line-clamp-3">
                  {project.description || "설명이 입력되지 않았습니다."}
                </p>
                <p className="mt-4 text-meta">
                  생성일 {formatDate(project.createdAt)}
                </p>
              </Link>
              {/* 카드 전체가 링크라 그 안에 넣을 수 없어 카드 위에 겹쳐 둔다. */}
              <Link
                href={`/projects/${project.id}/edit`}
                className="absolute right-4 top-4 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                수정
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
