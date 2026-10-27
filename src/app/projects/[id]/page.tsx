import Link from "next/link";
import { notFound } from "next/navigation";
import { createMaterialAction } from "@/lib/actions";
import { getStore } from "@/lib/storage";
import ObsidianExportPanel from "@/components/ObsidianExportPanel";
import { getProjectFolderPath } from "@/lib/obsidian/exporter";
import { getObsidianSettings } from "@/lib/obsidian/settingsStore";
import GoogleDriveExportPanel from "@/components/GoogleDriveExportPanel";
import { getGoogleAuthStatus } from "@/lib/googleDrive/status";
import ProvisioningStatusPanel from "@/components/ProvisioningStatusPanel";

// 로컬 파일에 저장된 최신 자료 목록을 매 요청마다 읽어야 하므로
// 정적 프리렌더링 대신 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default async function ProjectDetailPage({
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

  const materials = await store.listMaterials(id);
  const addMaterial = createMaterialAction.bind(null, id);

  const obsidianSettings = await getObsidianSettings();
  const previewFolderPath = getProjectFolderPath(
    obsidianSettings.vaultPath,
    project
  );
  const googleAuthStatus = await getGoogleAuthStatus();

  const provisioningLog = await store.listProvisioningLogForProject(id);
  const latestObsidianProvisioning = provisioningLog.find(
    (entry) => entry.provider === "obsidian"
  );
  const latestDriveProvisioning = provisioningLog.find(
    (entry) => entry.provider === "google-drive"
  );

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href="/projects" className="text-sm text-indigo-600 hover:underline">
          ← 프로젝트 목록으로
        </Link>
        <div className="mt-2 flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">{project.name}</h1>
          <p className="text-sm font-medium text-indigo-600">{project.topic}</p>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-600">
            {project.description || "설명이 입력되지 않았습니다."}
          </p>
          <p className="text-xs text-slate-400">
            생성일 {formatDate(project.createdAt)}
          </p>
          <div>
            <Link
              href={`/projects/${id}/thesis`}
              className="inline-flex items-center rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
            >
              학위논문 작성 →
            </Link>
          </div>
        </div>
      </div>

      <ProvisioningStatusPanel
        projectId={id}
        obsidianEntry={latestObsidianProvisioning}
        driveEntry={latestDriveProvisioning}
      />

      <ObsidianExportPanel
        projectId={id}
        vaultPath={obsidianSettings.vaultPath}
        previewFolderPath={previewFolderPath}
      />

      <GoogleDriveExportPanel projectId={id} authStatus={googleAuthStatus} />

      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-slate-900">
            연구 자료 ({materials.length})
          </h2>
        </div>

        <details className="group rounded-xl border border-slate-200 bg-white shadow-sm open:shadow-md">
          <summary className="cursor-pointer list-none px-5 py-3.5 text-sm font-semibold text-indigo-600 marker:content-none">
            + 새 연구 자료 추가
          </summary>
          <form
            action={addMaterial}
            className="flex flex-col gap-4 border-t border-slate-100 p-5"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="title" className="text-sm font-medium text-slate-700">
                  논문 제목 <span className="text-rose-500">*</span>
                </label>
                <input
                  id="title"
                  name="title"
                  type="text"
                  required
                  className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="authors" className="text-sm font-medium text-slate-700">
                  저자
                </label>
                <input
                  id="authors"
                  name="authors"
                  type="text"
                  className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="year" className="text-sm font-medium text-slate-700">
                  발행 연도
                </label>
                <input
                  id="year"
                  name="year"
                  type="text"
                  inputMode="numeric"
                  placeholder="예) 2023"
                  className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="keywords" className="text-sm font-medium text-slate-700">
                  키워드
                </label>
                <input
                  id="keywords"
                  name="keywords"
                  type="text"
                  placeholder="쉼표(,)로 구분하여 입력"
                  className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="abstract" className="text-sm font-medium text-slate-700">
                  초록
                </label>
                <textarea
                  id="abstract"
                  name="abstract"
                  rows={3}
                  className="resize-none rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="memo" className="text-sm font-medium text-slate-700">
                  연구 메모
                </label>
                <textarea
                  id="memo"
                  name="memo"
                  rows={3}
                  placeholder="이 자료를 연구에 어떻게 활용할지 메모하세요."
                  className="resize-none rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500"
              >
                자료 저장
              </button>
            </div>
          </form>
        </details>

        {materials.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            아직 등록된 연구 자료가 없습니다.
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {materials.map((material) => (
              <li
                key={material.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-semibold text-slate-900">{material.title}</h3>
                  <span className="text-xs text-slate-400">
                    등록일 {formatDate(material.createdAt)}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  {[material.authors, material.year].filter(Boolean).join(" · ") ||
                    "저자/연도 정보 없음"}
                </p>
                {material.keywords && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {material.keywords
                      .split(",")
                      .map((k) => k.trim())
                      .filter(Boolean)
                      .map((keyword) => (
                        <span
                          key={keyword}
                          className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700"
                        >
                          {keyword}
                        </span>
                      ))}
                  </div>
                )}
                {material.abstract && (
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">
                    <span className="font-medium text-slate-700">초록 </span>
                    {material.abstract}
                  </p>
                )}
                {material.memo && (
                  <p className="mt-2 rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-600">
                    <span className="font-medium text-slate-700">연구 메모 </span>
                    {material.memo}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
