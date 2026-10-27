import Link from "next/link";
import { getStore } from "@/lib/storage";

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

export default async function ProjectsPage() {
  const projects = await getStore().listProjects();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">연구 프로젝트</h1>
          <p className="mt-1 text-sm text-slate-600">
            연구 프로젝트를 생성하고 관리합니다.
          </p>
        </div>
        <Link
          href="/projects/new"
          className="rounded-lg bg-indigo-600 px-4 py-2.5 text-center text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500"
        >
          + 새 프로젝트 만들기
        </Link>
      </div>

      {projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-slate-600">아직 생성된 연구 프로젝트가 없습니다.</p>
          <Link
            href="/projects/new"
            className="mt-4 inline-block rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500"
          >
            첫 프로젝트 만들기
          </Link>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {projects.map((project) => (
            <li key={project.id}>
              <Link
                href={`/projects/${project.id}`}
                className="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
              >
                <h2 className="font-semibold text-slate-900">{project.name}</h2>
                <p className="mt-1 text-sm font-medium text-indigo-600">
                  {project.topic}
                </p>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600 line-clamp-3">
                  {project.description || "설명이 입력되지 않았습니다."}
                </p>
                <p className="mt-4 text-xs text-slate-400">
                  생성일 {formatDate(project.createdAt)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
