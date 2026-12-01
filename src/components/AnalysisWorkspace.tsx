"use client";

import Link from "next/link";
import { useActionState, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  runGapAnalysisAction,
  runMaterialCompareAction,
  runMaterialSummaryAction,
  runResearchQaAction,
  runResearchQuestionAction,
  runTrendAnalysisAction,
  type RunAnalysisActionState,
} from "@/lib/ai/analysis/actions";
import {
  COMPARE_MAX_MATERIALS,
  COMPARE_MIN_MATERIALS,
  GAP_FEW_MATERIALS,
  GAP_MIN_ANALYZED,
  QA_MAX_MATERIALS,
  QA_QUESTION_MAX,
  QA_QUESTION_MIN,
  RQ_FEW_MATERIALS,
  RQ_MAX_QUESTIONS,
  RQ_MIN_ANALYZED,
  RQ_MIN_QUESTIONS,
} from "@/lib/ai/analysis/prompts";
import {
  TREND_FEW_MATERIALS,
  TREND_MIN_ANALYZED,
  yearDistribution,
} from "@/lib/ai/analysis/trendStats";
import { EVIDENCE_LIMITS } from "@/lib/ai/analysis/evidence";
import TrendYearChart from "@/components/TrendYearChart";
import { MATERIAL_TYPE_LABEL } from "@/lib/materials";
import type { MaterialType } from "@/lib/types";

/** 화면에 필요한 자료 정보만(초록·발췌 본문은 보내지 않고 길이만). */
export interface AnalysisMaterialOption {
  id: string;
  projectId: string;
  projectName: string | null;
  title: string;
  authors: string;
  year: string;
  source: string;
  materialType: MaterialType | null;
  keywords: string;
  abstractChars: number;
  excerptChars: number;
  memoChars: number;
  analyzable: boolean;
}

export type WorkspaceKind = "summary" | "qa" | "compare" | "trend" | "gap" | "research-question";

const initialState: RunAnalysisActionState = { status: "idle", message: "" };

const SELECT_CLASS =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100";

const KIND_OPTIONS: { value: WorkspaceKind; label: string; hint: string }[] = [
  { value: "summary", label: "개별 자료 요약", hint: "자료 1건을 7개 항목으로 정리" },
  { value: "qa", label: "연구 Q&A", hint: `자료 최대 ${QA_MAX_MATERIALS}건을 근거로 질문에 답변` },
  {
    value: "compare",
    label: "자료 비교",
    hint: `자료 ${COMPARE_MIN_MATERIALS}~${COMPARE_MAX_MATERIALS}건의 공통점·차이점 비교`,
  },
  { value: "trend", label: "연구 동향", hint: "범위 안 자료의 시기별 주제·키워드 변화" },
  { value: "gap", label: "연구 공백", hint: "범위 안 자료에서 확인되는 한계와 공백 후보" },
  {
    value: "research-question",
    label: "연구 질문",
    hint: `연구 질문 후보 ${RQ_MIN_QUESTIONS}~${RQ_MAX_QUESTIONS}개와 후속 연구 방향 제안`,
  },
];

function ErrorBox({ state }: { state: RunAnalysisActionState }) {
  if (state.status !== "error") return null;
  return (
    <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">
      {state.message}
      {state.failedAnalysisId && (
        <span className="mt-1 block text-xs">
          실패한 시도는 아래 분석 기록에 &lsquo;실패&rsquo;로 남았습니다.
        </span>
      )}
    </div>
  );
}

/**
 * 분석 실행 폼의 즉시 잠금. 버튼의 disabled는 다음 화면 갱신 때 반영되므로, 그 사이의 연속 클릭은
 * 실행 대기열에 쌓여 첫 요청이 실패하면 이어서 다시 전송된다. 첫 제출 순간에 잠그고 추가 제출을
 * 막으며(preventDefault → React가 액션을 실행하지 않음), 요청이 끝나면(성공·실패 모두) 다시 연다.
 */
function useSubmitLock(isPending: boolean) {
  const locked = useRef(false);
  const sawPending = useRef(false);
  useEffect(() => {
    if (isPending) {
      sawPending.current = true;
    } else if (sawPending.current) {
      sawPending.current = false;
      locked.current = false;
    }
  }, [isPending]);
  return (event: FormEvent<HTMLFormElement>) => {
    if (locked.current) {
      event.preventDefault();
      return;
    }
    locked.current = true;
  };
}

function Spinner({ label }: { label: string }) {
  return (
    <span className="flex items-center justify-center gap-2">
      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
      {label}
    </span>
  );
}

export default function AnalysisWorkspace({
  materials,
  projects,
  initialMaterialId,
  initialKind = "summary",
  initialQaMaterialIds = [],
  initialQuestion = "",
  initialCompareMaterialIds = [],
  initialProjectFilter = "",
  initialTypeFilter = "",
  linkedGap = null,
  connected,
}: {
  materials: AnalysisMaterialOption[];
  projects: { id: string; name: string }[];
  initialMaterialId?: string;
  initialKind?: WorkspaceKind;
  initialQaMaterialIds?: string[];
  initialQuestion?: string;
  initialCompareMaterialIds?: string[];
  initialProjectFilter?: string;
  initialTypeFilter?: string;
  // 연구 공백 결과에서 넘어왔을 때 참고할 gap 기록(AI 추론, 근거 아님)
  linkedGap?: { id: string; title: string; projectId: string; materialType: string } | null;
  connected: boolean;
}) {
  const initial = materials.find((m) => m.id === initialMaterialId);
  const [kind, setKind] = useState<WorkspaceKind>(initialKind);
  const [project, setProject] = useState(initialProjectFilter);
  const [type, setType] = useState(initialTypeFilter);
  const [selectedId, setSelectedId] = useState(initial?.id ?? "");
  // Q&A: 여러 건 선택(선택 순서 유지, 없는 자료는 제외)
  const [qaIds, setQaIds] = useState<string[]>(() =>
    initialQaMaterialIds
      .filter((id) => materials.some((m) => m.id === id))
      .slice(0, QA_MAX_MATERIALS)
  );
  const [question, setQuestion] = useState(initialQuestion);
  // 자료 비교: Q&A와 따로 여러 건 선택(선택 순서 유지, 없는 자료는 제외)
  const [compareIds, setCompareIds] = useState<string[]>(() =>
    initialCompareMaterialIds
      .filter((id) => materials.some((m) => m.id === id))
      .slice(0, COMPARE_MAX_MATERIALS)
  );
  const [state, formAction, isPending] = useActionState(
    runMaterialSummaryAction,
    initialState
  );
  const [qaState, qaFormAction, isQaPending] = useActionState(
    runResearchQaAction,
    initialState
  );
  const [compareState, compareFormAction, isComparePending] = useActionState(
    runMaterialCompareAction,
    initialState
  );
  const [trendState, trendFormAction, isTrendPending] = useActionState(
    runTrendAnalysisAction,
    initialState
  );
  const [gapState, gapFormAction, isGapPending] = useActionState(
    runGapAnalysisAction,
    initialState
  );
  const lockSummary = useSubmitLock(isPending);
  const lockQa = useSubmitLock(isQaPending);
  const lockCompare = useSubmitLock(isComparePending);
  const lockTrend = useSubmitLock(isTrendPending);
  const lockGap = useSubmitLock(isGapPending);
  const [rqState, rqFormAction, isRqPending] = useActionState(
    runResearchQuestionAction,
    initialState
  );
  const lockRq = useSubmitLock(isRqPending);
  const [gapLink, setGapLink] = useState(linkedGap);
  // 연구 동향·연구 공백·연구 질문은 자료를 고르지 않고 필터 범위 전체를 분석한다.
  const scopeMode = kind === "trend" || kind === "gap" || kind === "research-question";
  const gapLinkMatches =
    !!gapLink && gapLink.projectId === project && gapLink.materialType === type;

  const filtered = useMemo(
    () =>
      materials.filter(
        (m) => (!project || m.projectId === project) && (!type || m.materialType === type)
      ),
    [materials, project, type]
  );
  const selected = materials.find((m) => m.id === selectedId);
  const qaSelected = qaIds
    .map((id) => materials.find((m) => m.id === id))
    .filter((m): m is AnalysisMaterialOption => !!m);
  const qaFull = qaIds.length >= QA_MAX_MATERIALS;
  const questionLength = Array.from(question.trim()).length;
  const questionValid = questionLength >= QA_QUESTION_MIN && questionLength <= QA_QUESTION_MAX;
  const qaHasContent = qaSelected.some((m) => m.analyzable);
  const compareSelected = compareIds
    .map((id) => materials.find((m) => m.id === id))
    .filter((m): m is AnalysisMaterialOption => !!m);
  const compareFull = compareIds.length >= COMPARE_MAX_MATERIALS;
  const compareAnalyzable = compareSelected.filter((m) => m.analyzable).length;
  const compareReady =
    compareSelected.length >= COMPARE_MIN_MATERIALS && compareAnalyzable >= COMPARE_MIN_MATERIALS;
  // 여러 건 선택 모드(Q&A·자료 비교)에서 목록이 쓰는 값
  const multiIds = kind === "compare" ? compareIds : qaIds;
  const multiMax = kind === "compare" ? COMPARE_MAX_MATERIALS : QA_MAX_MATERIALS;
  const multiFull = kind === "compare" ? compareFull : qaFull;
  // 연구 동향: 현재 필터로 고른 자료 전체가 분석 범위(미리보기용 집계, 실제 계산은 서버에서 다시 함)
  const trendAnalyzable = filtered.filter((m) => m.analyzable).length;
  const trendDistribution = yearDistribution(
    filtered.map((m) => ({ year: m.year, analyzed: m.analyzable }))
  );
  const trendScopeLabel =
    [
      project ? `프로젝트 「${projects.find((p) => p.id === project)?.name ?? "?"}」` : "전체 연구 자료",
      type ? MATERIAL_TYPE_LABEL[type as MaterialType] : "",
    ]
      .filter(Boolean)
      .join(" · ");
  // 연구 공백: 초록만 있고 본문 발췌가 없는 자료 수(미리보기, 실제 계산은 서버에서 다시 함)
  const gapAbstractOnly = filtered.filter((m) => m.analyzable && m.abstractChars > 0 && m.excerptChars === 0).length;

  function toggleQa(id: string) {
    setQaIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= QA_MAX_MATERIALS
          ? prev
          : [...prev, id]
    );
  }

  function toggleCompare(id: string) {
    setCompareIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= COMPARE_MAX_MATERIALS
          ? prev
          : [...prev, id]
    );
  }

  function toggleMulti(id: string) {
    if (kind === "compare") toggleCompare(id);
    else toggleQa(id);
  }

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="분석 종류" className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5">
        {KIND_OPTIONS.map((option) => {
          const active = kind === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setKind(option.value)}
              className={`flex flex-col items-start rounded-lg px-3 py-2 text-left transition-colors odd:last:col-span-2 ${
                active ? "bg-navy-700 text-white" : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span className="text-sm font-semibold">{option.label}</span>
              <span className={`text-[11px] ${active ? "text-navy-100" : "text-slate-400"}`}>
                {option.hint}
              </span>
            </button>
          );
        })}
      </div>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-semibold text-slate-900">
            {scopeMode ? "1. 분석 범위" : `1. 자료 선택${kind !== "summary" ? " (여러 건)" : ""}`}
          </h2>
          <span className="text-xs text-slate-500">
            {filtered.length}건 / 전체 {materials.length}건
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            프로젝트
            <select value={project} onChange={(e) => setProject(e.target.value)} className={SELECT_CLASS}>
              <option value="">전체</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            자료 유형
            <select value={type} onChange={(e) => setType(e.target.value)} className={SELECT_CLASS}>
              <option value="">전체</option>
              {Object.entries(MATERIAL_TYPE_LABEL).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {scopeMode && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600" aria-live="polite">
            프로젝트·자료 유형 필터에 맞는 자료 <strong className="text-slate-900">{filtered.length}건</strong>이
            분석 대상입니다. (초록·발췌가 있는 자료 {trendAnalyzable}건 · 내용 부족{" "}
            {filtered.length - trendAnalyzable}건)
          </p>
        )}

        {(kind === "qa" || kind === "compare") && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
            <span className={multiFull ? "font-semibold text-amber-700" : "text-slate-600"} aria-live="polite">
              선택 {multiIds.length} / {multiMax}건
              {multiFull && " · 최대 개수에 도달했습니다"}
            </span>
            {multiIds.length > 0 && (
              <button
                type="button"
                onClick={() => (kind === "compare" ? setCompareIds([]) : setQaIds([]))}
                className="font-medium text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
              >
                선택 모두 해제
              </button>
            )}
          </div>
        )}

        {materials.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            분석할 연구 자료가 없습니다.{" "}
            <Link href="/projects" className="font-semibold text-navy-700 hover:underline">
              연구 프로젝트
            </Link>
            에서 자료를 먼저 등록하세요.
          </div>
        ) : filtered.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            조건에 맞는 자료가 없습니다.
          </p>
        ) : (
          <ul
            role={kind === "summary" ? "radiogroup" : "group"}
            aria-label="분석할 자료"
            className="flex max-h-80 flex-col gap-1.5 overflow-y-auto pr-1"
          >
            {scopeMode &&
              filtered.map((m) => (
                <li
                  key={m.id}
                  className={`flex items-start gap-3 rounded-lg border border-slate-200 px-3 py-2.5 ${
                    m.analyzable ? "" : "opacity-60"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-slate-900">{m.title}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {[m.authors, m.year || "연도 없음"].filter(Boolean).join(" · ")}
                      {m.projectName && ` · ${m.projectName}`}
                    </span>
                  </span>
                  {!m.analyzable && (
                    <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                      내용 부족
                    </span>
                  )}
                </li>
              ))}
            {!scopeMode && filtered.map((m) => {
              const active = kind === "summary" ? m.id === selectedId : multiIds.includes(m.id);
              const blocked = kind !== "summary" && !active && multiFull;
              return (
                <li key={m.id}>
                  <label
                    className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                      active
                        ? "border-navy-300 bg-navy-50"
                        : blocked
                          ? "cursor-not-allowed border-slate-200 opacity-50"
                          : "cursor-pointer border-slate-200 hover:bg-slate-50"
                    } ${active ? "cursor-pointer" : ""}`}
                  >
                    {kind === "summary" ? (
                      <input
                        type="radio"
                        name="material-choice"
                        value={m.id}
                        checked={active}
                        onChange={() => setSelectedId(m.id)}
                        className="mt-1 accent-navy-700"
                      />
                    ) : (
                      <input
                        type="checkbox"
                        name={kind === "compare" ? "compare-choice" : "qa-choice"}
                        value={m.id}
                        checked={active}
                        disabled={blocked}
                        onChange={() => toggleMulti(m.id)}
                        className="mt-1 accent-navy-700"
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-slate-900">{m.title}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {[m.authors, m.year].filter(Boolean).join(" · ") || "저자·연도 정보 없음"}
                        {m.projectName && ` · ${m.projectName}`}
                      </span>
                    </span>
                    {!m.analyzable && (
                      <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                        내용 부족
                      </span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {kind === "summary" ? (
        <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="font-semibold text-slate-900">2. 분석 실행 · 개별 자료 요약</h2>
          {!selected ? (
            <p className="text-sm text-slate-500">위 목록에서 분석할 자료를 한 건 선택하세요.</p>
          ) : (
            <>
              <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 rounded-lg bg-slate-50 p-3 text-sm">
                <dt className="text-slate-500">제목</dt>
                <dd className="font-medium text-slate-900">{selected.title}</dd>
                <dt className="text-slate-500">저자·연도</dt>
                <dd className="text-slate-700">
                  {[selected.authors, selected.year].filter(Boolean).join(" · ") || "없음"}
                </dd>
                <dt className="text-slate-500">출처</dt>
                <dd className="text-slate-700">{selected.source || "없음"}</dd>
                <dt className="text-slate-500">자료 유형</dt>
                <dd className="text-slate-700">
                  {selected.materialType ? MATERIAL_TYPE_LABEL[selected.materialType] : "미지정"}
                </dd>
                <dt className="text-slate-500">분석할 내용</dt>
                <dd className="text-slate-700">
                  초록 {selected.abstractChars}자 · 발췌 {selected.excerptChars}자 · 메모{" "}
                  {selected.memoChars}자
                </dd>
              </dl>
              {!selected.analyzable && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
                  이 자료에는 분석할 초록이나 본문 발췌가 부족해 AI를 호출하지 않습니다.{" "}
                  <Link
                    href={`/projects/${selected.projectId}/materials/${selected.id}/edit`}
                    className="font-semibold underline"
                  >
                    자료 수정
                  </Link>
                  에서 초록이나 본문 발췌를 입력하세요.
                </div>
              )}
            </>
          )}

          <form action={formAction} onSubmit={lockSummary} className="flex flex-col gap-3">
            <input type="hidden" name="materialId" value={selectedId} />
            <button
              type="submit"
              disabled={!selected || !selected.analyzable || isPending}
              className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isPending ? <Spinner label="AI가 자료를 분석하는 중… (최대 1분)" /> : "분석 시작"}
            </button>
            {!connected && (
              <p className="text-xs text-amber-700">
                현재 AI가 연결되어 있지 않아 분석을 실행할 수 없습니다.
              </p>
            )}
            <ErrorBox state={state} />
          </form>
        </section>
      ) : kind === "trend" ? (
        <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="font-semibold text-slate-900">2. 분석 실행 · 연구 동향</h2>
          <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 rounded-lg bg-slate-50 p-3 text-sm">
            <dt className="text-slate-500">분석 범위</dt>
            <dd className="font-medium text-slate-900">{trendScopeLabel}</dd>
            <dt className="text-slate-500">대상 자료</dt>
            <dd className="text-slate-700">
              {filtered.length}건 (분석 가능 {trendAnalyzable}건)
            </dd>
          </dl>
          <div>
            <h3 className="mb-2 text-xs font-semibold text-slate-600">연도별 자료 분포</h3>
            <TrendYearChart
              distribution={trendDistribution}
              totalLabel="분석 범위 자료"
              partLabel="초록·발췌가 있는 자료"
            />
          </div>
          {trendAnalyzable < TREND_MIN_ANALYZED ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              초록이나 본문 발췌가 있는 자료가 {TREND_MIN_ANALYZED}건 이상이어야 연구 동향을 분석할 수 있어 AI를
              호출하지 않습니다. 필터를 넓히거나 자료에 초록·발췌를 입력하세요.
            </div>
          ) : (
            <>
              {trendAnalyzable < TREND_FEW_MATERIALS && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  분석할 자료가 {trendAnalyzable}건으로 적어, 결과를 연구 동향으로 일반화하기 어렵습니다.
                </p>
              )}
              {trendAnalyzable > EVIDENCE_LIMITS.maxMaterials && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  한 번에 최대 {EVIDENCE_LIMITS.maxMaterials}건까지 분석합니다. 연도별로 고르게 넣고, 나머지는
                  제외 목록에 기록합니다.
                </p>
              )}
            </>
          )}

          <form action={trendFormAction} onSubmit={lockTrend} className="flex flex-col gap-3">
            <input type="hidden" name="projectId" value={project} />
            <input type="hidden" name="materialType" value={type} />
            <button
              type="submit"
              disabled={trendAnalyzable < TREND_MIN_ANALYZED || isTrendPending}
              className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isTrendPending ? (
                <Spinner label="AI가 연구 동향을 분석하는 중… (최대 1분)" />
              ) : (
                "연구 동향 분석 실행"
              )}
            </button>
            <p className="text-xs text-slate-400">
              등록된 자료만으로 분석하며, 해당 분야 전체의 연구 동향을 대표하지 않습니다.
            </p>
            {!connected && (
              <p className="text-xs text-amber-700">
                현재 AI가 연결되어 있지 않아 연구 동향을 분석할 수 없습니다.
              </p>
            )}
            <ErrorBox state={trendState} />
          </form>
        </section>
      ) : kind === "gap" ? (
        <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="font-semibold text-slate-900">2. 분석 실행 · 연구 공백</h2>
          <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 rounded-lg bg-slate-50 p-3 text-sm">
            <dt className="text-slate-500">분석 범위</dt>
            <dd className="font-medium text-slate-900">{trendScopeLabel}</dd>
            <dt className="text-slate-500">대상 자료</dt>
            <dd className="text-slate-700">
              {filtered.length}건 (분석 가능 {trendAnalyzable}건)
            </dd>
            <dt className="text-slate-500">분석할 내용</dt>
            <dd className="text-slate-700">
              {Math.min(trendAnalyzable, EVIDENCE_LIMITS.maxMaterials)}건의 초록·본문 발췌
              {gapAbstractOnly > 0 && ` (초록만 있는 자료 ${gapAbstractOnly}건)`}
            </dd>
          </dl>
          <p className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-xs leading-relaxed text-navy-950">
            결과는 &lsquo;현재 등록된 자료의 범위에서 확인되는 공백&rsquo;입니다. 등록된 자료에서 다루지 않았다고 해서
            학계 전체에서 연구되지 않았다는 뜻은 아니며, 원문에서 직접 확인된 내용과 AI의 추론을 나눠 표시합니다.
          </p>
          {trendAnalyzable < GAP_MIN_ANALYZED ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              초록이나 본문 발췌가 있는 자료가 {GAP_MIN_ANALYZED}건 이상이어야 연구 공백을 분석할 수 있어 AI를
              호출하지 않습니다. 필터를 넓히거나 자료에 초록·발췌를 입력하세요.
            </div>
          ) : (
            <>
              {trendAnalyzable < GAP_FEW_MATERIALS && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  분석할 자료가 {trendAnalyzable}건으로 적어 연구 공백을 판단하기 어렵습니다. 결과는 참고용 후보로만
                  보세요.
                </p>
              )}
              {trendAnalyzable > EVIDENCE_LIMITS.maxMaterials && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  한 번에 최대 {EVIDENCE_LIMITS.maxMaterials}건까지 분석합니다. 나머지는 제외 목록에 기록합니다.
                </p>
              )}
            </>
          )}

          <form action={gapFormAction} onSubmit={lockGap} className="flex flex-col gap-3">
            <input type="hidden" name="projectId" value={project} />
            <input type="hidden" name="materialType" value={type} />
            <button
              type="submit"
              disabled={trendAnalyzable < GAP_MIN_ANALYZED || isGapPending}
              className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isGapPending ? (
                <Spinner label="AI가 연구 공백을 탐색하는 중… (최대 1분)" />
              ) : (
                "연구 공백 분석 실행"
              )}
            </button>
            {!connected && (
              <p className="text-xs text-amber-700">
                현재 AI가 연결되어 있지 않아 연구 공백을 분석할 수 없습니다.
              </p>
            )}
            <ErrorBox state={gapState} />
          </form>
        </section>
      ) : kind === "research-question" ? (
        <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="font-semibold text-slate-900">2. 분석 실행 · 연구 질문·후속 연구</h2>
          <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 rounded-lg bg-slate-50 p-3 text-sm">
            <dt className="text-slate-500">분석 범위</dt>
            <dd className="font-medium text-slate-900">{trendScopeLabel}</dd>
            <dt className="text-slate-500">대상 자료</dt>
            <dd className="text-slate-700">
              {filtered.length}건 (분석 가능 {trendAnalyzable}건 · 내용 부족 {filtered.length - trendAnalyzable}건)
            </dd>
            <dt className="text-slate-500">분석할 내용</dt>
            <dd className="text-slate-700">
              {Math.min(trendAnalyzable, EVIDENCE_LIMITS.maxMaterials)}건의 초록·본문 발췌
              {gapAbstractOnly > 0 && ` (초록만 있는 자료 ${gapAbstractOnly}건)`}
            </dd>
          </dl>
          {gapLink && (
            <div
              className={`flex flex-col gap-1 rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                gapLinkMatches ? "border-navy-200 bg-navy-50 text-navy-950" : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              <span>
                {/* 제목 "연구 공백: <범위>"에서 범위만 보여 줘 '연구 공백'이 겹치지 않게 한다(「」도 한 번만). */}
                {gapLink.title.startsWith("연구 공백: ") ? (
                  <>
                    <strong>{gapLink.title.slice("연구 공백: ".length)}</strong> 범위의
                  </>
                ) : (
                  <strong>{gapLink.title.includes("「") ? gapLink.title : `「${gapLink.title}」`}</strong>
                )}{" "}
                연구 공백 분석 결과(공백 후보)를 질문 방향을 잡는 데 참고합니다. AI 추론이므로 근거로는 쓰지 않습니다.
              </span>
              {!gapLinkMatches && <span>지금 필터가 그 분석의 범위와 달라, 실행해도 참고하지 않습니다.</span>}
              <button
                type="button"
                onClick={() => setGapLink(null)}
                className="self-start font-medium underline-offset-2 hover:underline"
              >
                연결 해제
              </button>
            </div>
          )}
          <p className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-xs leading-relaxed text-navy-950">
            자료에서 확인되는 내용과 AI가 제안한 내용을 나눠 표시하고, 근거가 부족한 제안에는 &lsquo;추가 검토
            필요&rsquo;를 붙입니다. 학술적 의의와 연구 가능성은 제안일 뿐 확정된 평가가 아닙니다.
          </p>
          {trendAnalyzable < RQ_MIN_ANALYZED ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              초록이나 본문 발췌가 있는 자료가 {RQ_MIN_ANALYZED}건 이상이어야 연구 질문을 제안할 수 있어 AI를
              호출하지 않습니다. 필터를 넓히거나 자료에 초록·발췌를 입력하세요.
            </div>
          ) : (
            <>
              {trendAnalyzable < RQ_FEW_MATERIALS && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  분석할 자료가 {trendAnalyzable}건으로 적어 연구 질문의 근거가 제한적입니다.
                </p>
              )}
              {trendAnalyzable > EVIDENCE_LIMITS.maxMaterials && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  한 번에 최대 {EVIDENCE_LIMITS.maxMaterials}건까지 분석합니다. 나머지는 제외 목록에 기록합니다.
                </p>
              )}
            </>
          )}

          <form action={rqFormAction} onSubmit={lockRq} className="flex flex-col gap-3">
            <input type="hidden" name="projectId" value={project} />
            <input type="hidden" name="materialType" value={type} />
            {gapLink && gapLinkMatches && <input type="hidden" name="gapAnalysisId" value={gapLink.id} />}
            <button
              type="submit"
              disabled={trendAnalyzable < RQ_MIN_ANALYZED || isRqPending}
              className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isRqPending ? <Spinner label="AI가 연구 질문을 구성하는 중… (최대 1분)" /> : "연구 질문 제안 실행"}
            </button>
            {!connected && (
              <p className="text-xs text-amber-700">
                현재 AI가 연결되어 있지 않아 연구 질문을 제안할 수 없습니다.
              </p>
            )}
            <ErrorBox state={rqState} />
          </form>
        </section>
      ) : kind === "compare" ? (
        <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="font-semibold text-slate-900">2. 비교 실행 · 자료 비교</h2>
          {compareSelected.length === 0 ? (
            <p className="text-sm text-slate-500">
              위 목록에서 비교할 자료를 {COMPARE_MIN_MATERIALS}~{COMPARE_MAX_MATERIALS}건 선택하세요.
            </p>
          ) : (
            <ol className="flex flex-col gap-1.5" aria-label="비교할 자료">
              {compareSelected.map((m, i) => (
                <li
                  key={m.id}
                  className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm"
                >
                  <span className="shrink-0 font-semibold text-navy-800">{i + 1}.</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-slate-900">{m.title}</span>
                    <span className="block text-xs text-slate-500">
                      {[m.authors, m.year].filter(Boolean).join(" · ") || "저자·연도 정보 없음"}
                      {!m.analyzable && " · 초록·발췌 부족"}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleCompare(m.id)}
                    aria-label={`${m.title} 선택 해제`}
                    className="shrink-0 rounded-full px-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ol>
          )}
          {compareSelected.length === 1 && (
            <p className="text-sm text-slate-500">비교하려면 자료를 1건 더 선택하세요.</p>
          )}
          {compareSelected.length >= COMPARE_MIN_MATERIALS && compareAnalyzable < COMPARE_MIN_MATERIALS && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              초록이나 본문 발췌가 있는 자료가 {COMPARE_MIN_MATERIALS}건 이상이어야 비교할 수 있어 AI를
              호출하지 않습니다. 내용이 있는 자료를 함께 선택하세요.
            </div>
          )}

          <form action={compareFormAction} onSubmit={lockCompare} className="flex flex-col gap-3">
            {compareIds.map((id) => (
              <input key={id} type="hidden" name="materialIds" value={id} />
            ))}
            <input type="hidden" name="projectId" value={project} />
            <button
              type="submit"
              disabled={!compareReady || isComparePending}
              className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isComparePending ? (
                <Spinner label="AI가 자료를 비교하는 중… (최대 1분)" />
              ) : (
                "비교 분석 실행"
              )}
            </button>
            <p className="text-xs text-slate-400">
              선택한 자료에 나타나지 않은 연구 방법이나 결과는 &lsquo;자료에서 확인할 수 없음&rsquo;으로
              표시합니다.
            </p>
            {!connected && (
              <p className="text-xs text-amber-700">
                현재 AI가 연결되어 있지 않아 비교 분석을 실행할 수 없습니다.
              </p>
            )}
            <ErrorBox state={compareState} />
          </form>
        </section>
      ) : (
        <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="font-semibold text-slate-900">2. 질문하기 · 연구 Q&A</h2>
          {qaSelected.length === 0 ? (
            <p className="text-sm text-slate-500">
              위 목록에서 근거로 쓸 자료를 1~{QA_MAX_MATERIALS}건 선택하세요.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-1.5" aria-label="선택한 자료">
              {qaSelected.map((m, i) => (
                <li
                  key={m.id}
                  className="inline-flex max-w-full items-center gap-1 rounded-full bg-navy-50 py-0.5 pl-2.5 pr-1 text-xs text-navy-900"
                >
                  <span className="font-semibold">{i + 1}.</span>
                  <span className="truncate">{m.title}</span>
                  <button
                    type="button"
                    onClick={() => toggleQa(m.id)}
                    aria-label={`${m.title} 선택 해제`}
                    className="rounded-full px-1.5 text-navy-600 hover:bg-navy-100 hover:text-navy-900"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {qaSelected.length > 0 && !qaHasContent && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              선택한 자료에 초록이나 본문 발췌가 없어 AI를 호출하지 않습니다. 내용이 있는 자료를 함께
              선택하세요.
            </div>
          )}

          <form action={qaFormAction} onSubmit={lockQa} className="flex flex-col gap-3">
            {qaIds.map((id) => (
              <input key={id} type="hidden" name="materialIds" value={id} />
            ))}
            <input type="hidden" name="projectId" value={project} />
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
              질문
              <textarea
                name="question"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                rows={4}
                maxLength={QA_QUESTION_MAX}
                placeholder="예) 선택한 자료에서 김치와 파오차이의 발효 온도 조건은 어떻게 다른가요?"
                className="resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-800 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
              />
              <span className="self-end text-[11px] text-slate-400">
                {questionLength} / {QA_QUESTION_MAX}자
              </span>
            </label>
            <button
              type="submit"
              disabled={qaSelected.length === 0 || !qaHasContent || !questionValid || isQaPending}
              className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isQaPending ? <Spinner label="자료를 근거로 답변을 찾는 중… (최대 1분)" /> : "질문 보내기"}
            </button>
            <p className="text-xs text-slate-400">
              선택한 자료로 답할 수 없는 질문에는 &lsquo;등록된 자료만으로는 답변하기 어렵습니다&rsquo;라고
              표시합니다.
            </p>
            {!connected && (
              <p className="text-xs text-amber-700">
                현재 AI가 연결되어 있지 않아 질문에 답변할 수 없습니다.
              </p>
            )}
            <ErrorBox state={qaState} />
          </form>
        </section>
      )}
    </div>
  );
}
