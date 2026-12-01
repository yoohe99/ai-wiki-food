import Link from "next/link";
import { isReadOnlyDemo } from "@/lib/demoMode";
import AnalysisResult, { ANALYSIS_KIND_BADGE_CLASS, ANALYSIS_STATUS_CLASS } from "@/components/AnalysisResult";
import AnalysisHistoryProjectFilter from "@/components/AnalysisHistoryProjectFilter";
import AnalysisWorkspace, {
  type AnalysisMaterialOption,
} from "@/components/AnalysisWorkspace";
import ConfirmDeleteDialog from "@/components/ConfirmDeleteDialog";
import NoticeBanner from "@/components/NoticeBanner";
import { deleteAnalysisAction } from "@/lib/ai/analysis/actions";
import { getAnalysis, listAnalyses } from "@/lib/ai/analysis/history";
import {
  analysisProjectScope,
  matchesProjectFilter,
  parseAnalysisProjectFilter,
  projectFilterValue,
} from "@/lib/ai/analysis/projectScope";
import {
  AI_ANALYSIS_KIND_LABEL,
  AI_ANALYSIS_STATUS_LABEL,
} from "@/lib/ai/analysis/schema";
import {
  hasAnalyzableContent,
  readGapResult,
  readResearchQuestionResult,
  readTrendResult,
} from "@/lib/ai/analysis/service";
import { getGeminiEnv } from "@/lib/ai/env";
import { getStore } from "@/lib/storage";
import { requirePersonal } from "@/lib/auth/dal";

// 최신 자료·분석 기록과 AI 연결 여부를 매 요청마다 확인한다.
export const dynamic = "force-dynamic";

function charCount(value: string) {
  return Array.from(value.trim()).length;
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("ko-KR", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function AnalysisPage({
  searchParams,
}: {
  searchParams: Promise<{
    open?: string | string[];
    material?: string | string[];
    notice?: string | string[];
    history?: string | string[];
    kind?: string | string[];
    from?: string | string[];
    project?: string | string[];
  }>;
}) {
  await requirePersonal(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const params = await searchParams;
  const openId = typeof params.open === "string" ? params.open : undefined;
  const materialParam = typeof params.material === "string" ? params.material : undefined;
  // 분석 기록 목록 거르기: 전체 / 개별 자료 요약 / 연구 Q&A / 자료 비교 / 연구 동향 / 연구 공백 / 연구 질문
  const historyFilter =
    params.history === "summary" ||
    params.history === "qa" ||
    params.history === "compare" ||
    params.history === "trend" ||
    params.history === "gap" ||
    params.history === "research-question"
      ? params.history
      : "all";

  const store = getStore();
  // 다음 단계 링크로 들어온 경우(기록을 여는 중이 아닐 때만)
  // - 연구 공백 결과 → ?kind=research-question&from=<gap id>
  // - 연구 동향 결과 → ?kind=gap&from=<trend id>
  // - 자료 요약 결과 → ?kind=compare&material=<자료 id>
  const fromRqLink = !openId && params.kind === "research-question";
  const fromGapLink = !openId && params.kind === "gap";
  const fromCompareLink = !openId && params.kind === "compare" && !!materialParam;
  const fromGapId =
    (fromRqLink || fromGapLink) && typeof params.from === "string" ? params.from : undefined;
  const [projects, materials, analyses, opened, fromGapRecord] = await Promise.all([
    store.listProjects(),
    store.listAllMaterials(),
    listAnalyses(),
    openId ? getAnalysis(openId) : Promise.resolve(undefined),
    fromGapId ? getAnalysis(fromGapId) : Promise.resolve(undefined),
  ]);
  // 키 값은 쓰지 않고 "설정되어 있는지"만 화면에 넘긴다.
  const connected = getGeminiEnv() !== null;

  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  const options: AnalysisMaterialOption[] = materials.map((m) => ({
    id: m.id,
    projectId: m.projectId,
    projectName: projectNames.get(m.projectId) ?? null,
    title: m.title,
    authors: m.authors,
    year: m.year,
    source: m.source,
    materialType: m.materialType,
    keywords: m.keywords,
    abstractChars: charCount(m.abstract),
    excerptChars: charCount(m.excerpt),
    memoChars: charCount(m.memo),
    analyzable: hasAnalyzableContent(m),
  }));
  const existingMaterialIds = new Set(materials.map((m) => m.id));
  const openedQa = opened?.kind === "qa";
  const openedCompare = opened?.kind === "compare";
  const openedTrend = opened?.kind === "trend";
  const openedTrendScope = openedTrend ? readTrendResult(opened.result)?.data.scope : undefined;
  const openedGap = opened?.kind === "gap";
  const openedGapScope = openedGap ? readGapResult(opened.result)?.data.scope : undefined;
  const openedRq = opened?.kind === "research-question";
  const openedRqScope = openedRq ? readResearchQuestionResult(opened.result)?.data.scope : undefined;
  // 연구 공백에서 넘어온 경우: 그 gap 기록의 범위로 필터를 맞추고 참고 대상으로 넘긴다.
  const fromGap =
    fromRqLink && fromGapRecord?.kind === "gap" && fromGapRecord.status === "completed"
      ? { record: fromGapRecord, scope: readGapResult(fromGapRecord.result)?.data.scope }
      : undefined;
  // 연구 동향에서 넘어온 경우: 그 trend 기록의 범위로 연구 공백 탭의 필터를 맞춘다.
  const fromTrendScope =
    fromGapLink && fromGapRecord?.kind === "trend" && fromGapRecord.status === "completed"
      ? readTrendResult(fromGapRecord.result)?.data.scope
      : undefined;
  const linkedGap =
    fromGap?.scope
      ? {
          id: fromGap.record.id,
          title: fromGap.record.title,
          projectId: fromGap.scope.projectId ?? "",
          materialType: fromGap.scope.materialType ?? "",
        }
      : null;
  // 범위 분석(동향·공백·연구 질문)을 다시 열면 그때의 프로젝트·유형 필터를 복원한다.
  const openedScope = openedTrendScope ?? openedGapScope ?? openedRqScope ?? fromGap?.scope ?? fromTrendScope;
  const scopeKind = openedTrend || openedGap || openedRq || fromRqLink || fromGapLink;
  const initialMaterialId =
    materialParam ??
    (openedQa || openedCompare || scopeKind ? undefined : opened?.materialIds[0]);
  // 프로젝트 필터(?project=<프로젝트 id> | multi | none). 기록의 프로젝트 구분은 projectScope.ts 규칙을 따른다.
  const existingProjectIds = new Set(projects.map((p) => p.id));
  const materialProject = new Map(materials.map((m) => [m.id, m.projectId]));
  const scopeOf = (a: (typeof analyses)[number]) => analysisProjectScope(a, materialProject, existingProjectIds);
  const projectFilter = parseAnalysisProjectFilter(params.project, existingProjectIds);
  const projectParam = projectFilterValue(projectFilter);
  const analysesInProject = analyses.filter((a) => matchesProjectFilter(scopeOf(a), projectFilter));
  const shownAnalyses =
    historyFilter === "all" ? analysesInProject : analysesInProject.filter((a) => a.kind === historyFilter);
  const listQuery = (openId: string | undefined, kindFilter: string) => {
    const q = new URLSearchParams();
    if (openId) q.set("open", openId);
    if (kindFilter !== "all") q.set("history", kindFilter);
    if (projectParam) q.set("project", projectParam);
    const query = q.toString();
    return `/analysis${query ? `?${query}` : ""}`;
  };
  const historyHref = (filter: string) => `${listQuery(opened?.id, filter)}#analysis-history`;

  return (
    <div className="flex flex-col gap-6">
      <NoticeBanner code={params.notice} />
      <div>
        <h1 className="text-page-title">AI 분석</h1>
        <p className="mt-1 text-sm text-slate-600">
          등록한 연구 자료를 AI가 읽고 정리합니다. 연구 과정에 맞춰 아래 순서로 쓸 수 있습니다.
        </p>
        <ol className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-2">
          <li>① <strong className="text-slate-800">자료 요약</strong> · 자료 1건의 주제·목적·방법·결과·한계</li>
          <li>② <strong className="text-slate-800">연구 Q&A</strong> · 고른 자료 최대 10건으로 질문에 답변</li>
          <li>③ <strong className="text-slate-800">자료 비교</strong> · 자료 2~10건의 공통점과 차이점</li>
          <li>④ <strong className="text-slate-800">연구 동향</strong> · 고른 범위 자료의 시기별 주제·키워드 변화</li>
          <li>⑤ <strong className="text-slate-800">연구 공백</strong> · 고른 범위에서 확인되는 한계와 공백 후보</li>
          <li>⑥ <strong className="text-slate-800">연구 질문</strong> · 연구 질문 후보와 후속 연구 방향 제안</li>
        </ol>
        <p className="mt-2 rounded-lg border border-navy-100 bg-navy-50 px-4 py-2.5 text-xs leading-relaxed text-navy-950">
          AI는 선택한 자료의 서지·초록·본문 발췌·메모만 근거로 분석하고, 내용마다 근거 자료 번호([M1])를
          붙입니다. 자료에 없는 내용은 &lsquo;자료에서 확인할 수 없음&rsquo;으로 표시하며, 근거와
          인용문은 앱이 원본 자료와 다시 대조해 확인 결과를 보여 줍니다.
        </p>
      </div>

      {!connected && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {isReadOnlyDemo() ? (
            "읽기 전용 시연판에서는 새 AI 분석을 실행하지 않습니다. 아래 분석 기록에서 실제로 저장된 분석 결과를 볼 수 있습니다."
          ) : (
            <>
              현재 AI 분석 기능은 연결되어 있지 않습니다. 서버에 <code>GEMINI_API_KEY</code> 환경변수를
              설정하면 분석을 실행할 수 있습니다. 저장된 분석 기록은 그대로 볼 수 있습니다.
            </>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <AnalysisWorkspace
          key={
            opened?.id ??
            (fromRqLink || fromGapLink
              ? `${params.kind}-${fromGapId ?? ""}`
              : `${fromCompareLink ? "compare-" : ""}${initialMaterialId ?? "none"}`)
          }
          materials={options}
          projects={projects.map((p) => ({ id: p.id, name: p.name }))}
          initialMaterialId={initialMaterialId}
          initialKind={
            openedQa
              ? "qa"
              : openedCompare
                ? "compare"
                : openedTrend
                  ? "trend"
                  : openedGap || fromGapLink
                    ? "gap"
                    : fromCompareLink
                      ? "compare"
                      : openedRq || fromRqLink
                        ? "research-question"
                        : "summary"
          }
          initialQaMaterialIds={openedQa ? opened.materialIds : []}
          initialQuestion={openedQa ? opened.request : ""}
          initialCompareMaterialIds={
            openedCompare ? opened.materialIds : fromCompareLink && materialParam ? [materialParam] : []
          }
          initialProjectFilter={
            scopeKind && opened
              ? openedScope?.projectId ??
                (opened.projectId && projects.some((p) => p.id === opened.projectId) ? opened.projectId : "")
              : openedScope?.projectId ?? ""
          }
          initialTypeFilter={openedScope?.materialType ?? ""}
          linkedGap={linkedGap}
          connected={connected}
        />

        <div id="analysis-result" className="scroll-mt-24">
          {opened ? (
            <AnalysisResult analysis={opened} existingMaterialIds={existingMaterialIds} />
          ) : (
            <div className="flex h-full min-h-48 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              {openId ? (
                <p>요청한 분석 기록을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.</p>
              ) : (
                <>
                  <p className="font-medium text-slate-700">분석 결과가 여기에 표시됩니다.</p>
                  <p className="mt-1">
                    왼쪽에서 자료를 고르고 &lsquo;분석 시작&rsquo;을 누르거나, 아래 기록에서 지난 분석을
                    여세요.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <section id="analysis-history" className="flex scroll-mt-24 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold text-slate-900">분석 기록</h2>
          <AnalysisHistoryProjectFilter
            value={projectParam}
            projects={projects.map((p) => ({ id: p.id, name: p.name }))}
            openId={opened?.id ?? ""}
            history={historyFilter === "all" ? "" : historyFilter}
          />
          <nav aria-label="분석 기록 종류" className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 text-xs">
            {[
              ["all", "전체"],
              ["summary", "자료 요약"],
              ["qa", "연구 Q&A"],
              ["compare", "자료 비교"],
              ["trend", "연구 동향"],
              ["gap", "연구 공백"],
              ["research-question", "연구 질문"],
            ].map(([value, label]) => (
              <Link
                key={value}
                href={historyHref(value)}
                aria-current={historyFilter === value ? "page" : undefined}
                className={`rounded-md px-3 py-1.5 font-medium ${
                  historyFilter === value ? "bg-white text-navy-800" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}{" "}
                {value === "all" ? analysesInProject.length : analysesInProject.filter((a) => a.kind === value).length}
              </Link>
            ))}
          </nav>
        </div>
        {shownAnalyses.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            {analyses.length === 0
              ? "아직 분석 기록이 없습니다. 분석을 실행하면 여기에 자동으로 저장됩니다."
              : analysesInProject.length === 0
                ? "선택한 프로젝트 조건에 맞는 분석 기록이 없습니다."
                : "이 종류의 분석 기록이 없습니다."}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {shownAnalyses.map((a) => {
              const isOpen = a.id === opened?.id;
              const scope = scopeOf(a);
              // Q&A는 질문을, 자료 비교는 기록 제목을, 요약은 자료 제목을 대표 문구로 보여 준다.
              const materialTitle =
                a.kind === "qa"
                  ? a.request || a.title
                  : a.kind === "compare" || a.kind === "trend" || a.kind === "gap" || a.kind === "research-question"
                    ? a.title
                    : a.evidence[0]?.title ?? a.title;
              return (
                <li
                  key={a.id}
                  className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5 ${
                    isOpen ? "bg-navy-50/60" : ""
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{materialTitle}</p>
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span>{formatDateTime(a.createdAt)}</span>
                      <span className={`rounded px-1.5 py-0.5 font-medium ${ANALYSIS_KIND_BADGE_CLASS[a.kind]}`}>
                        {AI_ANALYSIS_KIND_LABEL[a.kind]}
                      </span>
                      <span className="rounded border border-slate-200 px-1.5 py-0.5">
                        {scope.kind === "project"
                          ? projectNames.get(scope.projectId)
                          : scope.kind === "multi"
                            ? `여러 프로젝트 ${scope.projectIds.length}개`
                            : scope.deletedProjectId
                              ? "삭제된 프로젝트"
                              : "프로젝트 미지정"}
                      </span>
                      {(a.kind === "qa" ||
                        a.kind === "compare" ||
                        a.kind === "trend" ||
                        a.kind === "gap" ||
                        a.kind === "research-question") && (
                        <span>· 자료 {a.materialIds.length}건</span>
                      )}
                      <span className={`rounded px-1.5 py-0.5 font-medium ${ANALYSIS_STATUS_CLASS[a.status]}`}>
                        {AI_ANALYSIS_STATUS_LABEL[a.status]}
                      </span>
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Link
                      href={`${listQuery(a.id, historyFilter)}#analysis-result`}
                      aria-current={isOpen ? "true" : undefined}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                    >
                      {isOpen ? "보는 중" : "다시 열기"}
                    </Link>
                    <ConfirmDeleteDialog
                      triggerLabel="삭제"
                      triggerClassName="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50"
                      title="분석 기록을 삭제할까요?"
                      action={deleteAnalysisAction.bind(null, a.id)}
                    >
                      <p>
                        {/* 요약·비교·범위 분석 제목에는 이미 「」가 들어 있어, 없을 때만 감싼다(괄호 중복 방지). */}
                        {a.title.includes("「") ? a.title : `「${a.title}」`} 기록을 삭제합니다. 연구 자료는 지워지지 않으며, 삭제한 기록은{" "}
                        <code className="text-xs">data/trash</code> 폴더에 보관 파일로 남습니다.
                      </p>
                    </ConfirmDeleteDialog>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
