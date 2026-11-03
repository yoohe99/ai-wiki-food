import Link from "next/link";
import { notFound } from "next/navigation";
import { getStore } from "@/lib/storage";
import {
  MATERIAL_LANGUAGE_LABEL,
  MATERIAL_STATUS_LABEL,
  MATERIAL_TYPE_LABEL,
} from "@/lib/materials";
import ObsidianExportPanel from "@/components/ObsidianExportPanel";
import { getProjectFolderPath } from "@/lib/obsidian/exporter";
import { getObsidianSettings } from "@/lib/obsidian/settingsStore";
import GoogleDriveExportPanel from "@/components/GoogleDriveExportPanel";
import { getGoogleAuthStatus } from "@/lib/googleDrive/status";
import ProvisioningStatusPanel from "@/components/ProvisioningStatusPanel";
import ConfirmDeleteDialog from "@/components/ConfirmDeleteDialog";
import NoticeBanner from "@/components/NoticeBanner";
import { deleteMaterialAction, deleteProjectAction } from "@/lib/actions";

const EDIT_BUTTON_CLASS =
  "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50";
const DELETE_BUTTON_CLASS =
  "rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50";

// 로컬 파일에 저장된 최신 자료 목록을 매 요청마다 읽어야 하므로
// 정적 프리렌더링 대신 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

// 키워드·태그는 쉼표로 구분된 문자열로 저장된다.
function splitList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string | string[] }>;
}) {
  const { id } = await params;
  const { notice } = await searchParams;
  const store = getStore();
  const project = await store.getProject(id);

  if (!project) {
    notFound();
  }

  const [materials, thesis] = await Promise.all([
    store.listMaterials(id),
    store.getThesis(id),
  ]);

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
      <NoticeBanner code={notice} />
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
            {project.updatedAt && ` · 수정일 ${formatDate(project.updatedAt)}`}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href={`/projects/${id}/thesis`}
              className="inline-flex items-center rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
            >
              학위논문 작성 →
            </Link>
            <div className="flex gap-2">
              <Link href={`/projects/${id}/edit`} className={EDIT_BUTTON_CLASS}>
                프로젝트 수정
              </Link>
              <ConfirmDeleteDialog
                triggerLabel="프로젝트 삭제"
                triggerClassName={DELETE_BUTTON_CLASS}
                title="프로젝트를 삭제할까요?"
                confirmLabel="프로젝트 삭제"
                action={deleteProjectAction.bind(null, id)}
                requireText={project.name}
              >
                <p>
                  「{project.name}」 프로젝트를 삭제하면{" "}
                  <strong className="text-rose-600">
                    아래 연결 데이터도 앱에서 함께 사라집니다.
                  </strong>
                </p>
                <ul className="list-disc rounded-lg bg-rose-50 py-3 pl-8 pr-3 text-rose-800">
                  <li>연구 자료 {materials.length}건</li>
                  <li>학위논문 {thesis ? `1건 (장·절 ${thesis.sections.length}개)` : "없음"}</li>
                </ul>
                <p>
                  삭제 직전에 프로젝트·연구 자료·학위논문 전체를{" "}
                  <code className="text-xs">data/trash</code> 폴더에 보관 파일로 저장하므로
                  내용이 완전히 없어지지는 않습니다. 생성 이력({provisioningLog.length}건)은
                  기록으로 그대로 남고, 옵시디언·Google Drive에 만든 폴더와 파일은 건드리지
                  않습니다.
                </p>
              </ConfirmDeleteDialog>
            </div>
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold text-slate-900">
            연구 자료 ({materials.length})
          </h2>
          <Link
            href={`/projects/${id}/materials/new`}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500"
          >
            + 새 연구 자료 등록
          </Link>
        </div>

        {materials.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            아직 등록된 연구 자료가 없습니다.
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {materials.map((material) => (
              <li
                key={material.id}
                id={`material-${material.id}`}
                className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {material.materialType && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                        {MATERIAL_TYPE_LABEL[material.materialType]}
                      </span>
                    )}
                    {material.language && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-600">
                        {MATERIAL_LANGUAGE_LABEL[material.language]}
                      </span>
                    )}
                    <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-700">
                      {MATERIAL_STATUS_LABEL[material.status]}
                    </span>
                    <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
                      관련도 {material.relevance ?? "미평가"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Link
                      href={`/projects/${id}/materials/${material.id}/edit`}
                      className={EDIT_BUTTON_CLASS}
                    >
                      수정
                    </Link>
                    <ConfirmDeleteDialog
                      triggerLabel="삭제"
                      triggerClassName={DELETE_BUTTON_CLASS}
                      title="연구 자료를 삭제할까요?"
                      action={deleteMaterialAction.bind(null, id, material.id)}
                    >
                      <p>
                        「{material.title}」 자료를 목록에서 삭제합니다. 삭제한 내용은{" "}
                        <code className="text-xs">data/trash</code> 폴더에 보관 파일로
                        남습니다.
                      </p>
                    </ConfirmDeleteDialog>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-semibold text-slate-900">{material.title}</h3>
                  <span className="text-xs text-slate-400">
                    등록일 {formatDate(material.createdAt)}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  {[material.authors, material.year, material.source]
                    .filter(Boolean)
                    .join(" · ") || "저자/연도 정보 없음"}
                </p>
                {material.url && (
                  <a
                    href={material.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 block truncate text-xs text-indigo-600 hover:underline"
                  >
                    {material.url}
                  </a>
                )}
                {(material.keywords || material.tags) && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {splitList(material.keywords).map((keyword) => (
                      <span
                        key={`k-${keyword}`}
                        className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700"
                      >
                        {keyword}
                      </span>
                    ))}
                    {splitList(material.tags).map((tag) => (
                      <span
                        key={`t-${tag}`}
                        className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
                {material.chapterSection && (
                  <p className="mt-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">활용 장·절 </span>
                    {material.chapterSection}
                  </p>
                )}
                {material.abstract && (
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">
                    <span className="font-medium text-slate-700">초록 </span>
                    {material.abstract}
                  </p>
                )}
                {material.memo && (
                  <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-600">
                    <span className="font-medium text-slate-700">나의 관점 </span>
                    {material.memo}
                  </p>
                )}
                {material.excerpt && (
                  <blockquote className="mt-2 whitespace-pre-wrap border-l-2 border-slate-300 pl-3 text-sm leading-relaxed text-slate-500">
                    {material.excerpt}
                  </blockquote>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
