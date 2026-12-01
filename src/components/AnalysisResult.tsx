import Link from "next/link";
import {
  CITATION_DISCLAIMER,
  CLAIM_STATUS_LABEL,
  QUOTE_STATUS_LABEL,
  type ClaimEvidenceStatus,
  type QuoteStatus,
} from "@/lib/ai/analysis/citations";
import {
  COMPARE_INSUFFICIENT_TEXT,
  GAP_INSUFFICIENT_TEXT,
  GAP_SCOPE_PHRASE,
  NOT_FOUND_TEXT,
  QA_INSUFFICIENT_TEXT,
  RQ_INSUFFICIENT_TEXT,
  RQ_NEEDS_REVIEW_LABEL,
  TREND_INSUFFICIENT_TEXT,
} from "@/lib/ai/analysis/prompts";
import TrendYearChart from "@/components/TrendYearChart";
import {
  AI_ANALYSIS_KIND_LABEL,
  AI_ANALYSIS_STATUS_LABEL,
} from "@/lib/ai/analysis/schema";
import {
  GAP_BASIS_LABEL,
  GAP_FLAG_LABEL,
  readCompareResult,
  readGapResult,
  readQaResult,
  readResearchQuestionResult,
  RQ_BASIS_LABEL,
  RQ_FLAG_LABEL,
  readSummarySections,
  readTrendResult,
  TREND_EXCLUSION_LABEL,
  type CompareVerdict,
  type GapBasis,
  type GapStoredClaim,
  type GapVerdict,
  type TrendVerdict,
  type QaVerdict,
  type RqBasis,
  type RqStoredClaim,
  type RqVerdict,
} from "@/lib/ai/analysis/service";
import type { AiAnalysis, AiAnalysisClaim, AiAnalysisKind, AiAnalysisStatus } from "@/lib/types";

// 저장된 분석 기록 한 건을 보여 준다(방금 실행한 결과도, 다시 연 기록도 같은 화면).
// 근거 자료의 제목·저자는 기록에 저장된 원본 자료 정보(evidence)만 쓴다.

const CLAIM_STATUS_CLASS: Record<ClaimEvidenceStatus, string> = {
  supported: "bg-emerald-50 text-emerald-700",
  "needs-check": "bg-amber-50 text-amber-800",
  unverifiable: "bg-rose-50 text-rose-700",
  "no-evidence": "bg-slate-100 text-slate-600",
};

const QUOTE_STATUS_CLASS: Record<QuoteStatus, string> = {
  verified: "text-emerald-700",
  "not-found": "text-amber-700",
  "memo-only": "text-amber-700",
  "too-short": "text-amber-700",
  "invalid-ref": "text-rose-700",
};

// 기록 목록에서 분석 종류를 한눈에 구분하도록 종류마다 색을 달리한다(분석 화면·프로젝트 화면 공용).
export const ANALYSIS_KIND_BADGE_CLASS: Record<AiAnalysisKind, string> = {
  summary: "bg-sky-50 text-sky-700",
  qa: "bg-navy-50 text-navy-800",
  compare: "bg-teal-50 text-teal-700",
  trend: "bg-emerald-50 text-emerald-700",
  gap: "bg-navy-50 text-navy-800",
  "research-question": "bg-fuchsia-50 text-fuchsia-700",
  questions: "bg-slate-100 text-slate-600",
};

export const ANALYSIS_STATUS_CLASS: Record<AiAnalysisStatus, string> = {
  completed: "bg-emerald-50 text-emerald-700",
  failed: "bg-rose-50 text-rose-700",
  pending: "bg-slate-100 text-slate-600",
};

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const QA_VERDICT_NOTICE: Record<Exclude<QaVerdict, "answered">, string> = {
  insufficient: `${QA_INSUFFICIENT_TEXT}. AI가 선택한 자료에서 질문에 답할 근거를 찾지 못했습니다.`,
  ungrounded: `${QA_INSUFFICIENT_TEXT}. AI가 답을 내놓았지만 핵심 답변에 확인 가능한 근거 자료 번호가 없어, 앱이 근거 부족으로 판정했습니다. 아래 내용은 참고하지 마세요.`,
};

function ClaimItem({ claim }: { claim: AiAnalysisClaim }) {
  const notFound = claim.text === NOT_FOUND_TEXT;
  if (notFound) {
    return <li className="text-sm italic text-slate-400">{NOT_FOUND_TEXT}</li>;
  }
  return (
    <li className="flex flex-col gap-1.5">
      <p className="text-sm leading-relaxed text-slate-800">{claim.text}</p>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className={`rounded-md px-2 py-0.5 font-medium ${CLAIM_STATUS_CLASS[claim.status]}`}>
          {CLAIM_STATUS_LABEL[claim.status]}
        </span>
        {claim.sources.map((s) => (
          <span key={s.ref} className="rounded-md bg-navy-50 px-2 py-0.5 font-medium text-navy-800">
            [{s.ref}]
          </span>
        ))}
        {claim.invalidRefs.map((ref) => (
          <span key={ref} className="rounded-md bg-rose-50 px-2 py-0.5 text-rose-700 line-through">
            [{ref}] 근거 확인 불가
          </span>
        ))}
      </div>
      {claim.quotes.length > 0 && (
        <ul className="flex flex-col gap-1">
          {claim.quotes.map((q, i) => (
            <li key={i} className="border-l-2 border-slate-200 pl-3 text-xs leading-relaxed text-slate-600">
              &ldquo;{q.quote}&rdquo;{" "}
              <span className={`whitespace-nowrap font-semibold ${QUOTE_STATUS_CLASS[q.status]}`}>
                · [{q.ref}] {QUOTE_STATUS_LABEL[q.status]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

const COMPARE_VERDICT_NOTICE: Record<Exclude<CompareVerdict, "compared">, string> = {
  insufficient: `${COMPARE_INSUFFICIENT_TEXT}. AI가 선택한 자료에서 비교할 근거를 찾지 못했습니다.`,
  ungrounded: `${COMPARE_INSUFFICIENT_TEXT}. AI가 비교 내용을 내놓았지만 확인 가능한 근거 자료 번호가 하나도 없어, 앱이 근거 부족으로 판정했습니다. 아래 내용은 참고하지 마세요.`,
};

function ClaimList({ claims }: { claims: AiAnalysisClaim[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {claims.map((claim, i) => (
        <ClaimItem key={i} claim={claim} />
      ))}
    </ul>
  );
}

/** ② 자료 비교 결과: 요약 → 공통점·차이점 비교표 → 연구별 비교표 → 상호 보완 관계. */
function CompareView({
  compare,
  evidence,
}: {
  compare: NonNullable<ReturnType<typeof readCompareResult>>;
  evidence: AiAnalysis["evidence"];
}) {
  const dim = compare.verdict === "ungrounded" ? "opacity-70" : "";
  const card = `flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 ${dim}`;
  const byRef = new Map(evidence.map((e) => [e.ref, e]));

  return (
    <div className="flex flex-col gap-3">
      {compare.verdict !== "compared" && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-900">
          {COMPARE_VERDICT_NOTICE[compare.verdict]}
        </div>
      )}

      <section
        className={`flex flex-col gap-2 rounded-xl border bg-white p-4 ${
          compare.verdict === "compared" ? "border-navy-200" : "border-slate-200"
        } ${dim}`}
      >
        <h3 className="text-sm font-semibold text-slate-900">비교 결과 요약 · {compare.sections.overall.label}</h3>
        <ClaimList claims={compare.sections.overall.claims} />
      </section>

      <section className={card} aria-labelledby="compare-matrix-title">
        <h3 id="compare-matrix-title" className="text-sm font-semibold text-slate-900">
          공통점 및 차이점 비교표
        </h3>
        <div role="table" aria-labelledby="compare-matrix-title" className="flex flex-col divide-y divide-slate-100 rounded-lg border border-slate-200">
          <div role="row" className="hidden bg-slate-50 text-xs font-semibold text-slate-600 sm:grid sm:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,1fr)]">
            <span role="columnheader" className="px-3 py-2">구분</span>
            <span role="columnheader" className="border-l border-slate-200 px-3 py-2">공통점</span>
            <span role="columnheader" className="border-l border-slate-200 px-3 py-2">차이점</span>
          </div>
          {compare.aspects.map((aspect) => (
            <div
              key={aspect.key}
              role="row"
              className="grid grid-cols-1 sm:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,1fr)]"
            >
              <span role="rowheader" className="bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 sm:bg-transparent">
                {aspect.label}
              </span>
              <div role="cell" className="px-3 py-2 sm:border-l sm:border-slate-100">
                <p className="mb-1.5 text-[11px] font-semibold text-emerald-700 sm:hidden">공통점</p>
                <ClaimList claims={aspect.common} />
              </div>
              <div role="cell" className="border-t border-dashed border-slate-100 px-3 py-2 sm:border-l sm:border-t-0 sm:border-solid">
                <p className="mb-1.5 text-[11px] font-semibold text-rose-700 sm:hidden">차이점</p>
                <ClaimList claims={aspect.differences} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={card} aria-labelledby="compare-studies-title">
        <h3 id="compare-studies-title" className="text-sm font-semibold text-slate-900">
          연구별 비교 내용
        </h3>
        <p className="text-xs text-slate-400">자료가 많으면 표를 옆으로 밀어서 볼 수 있습니다.</p>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full border-collapse text-left">
            <thead className="bg-slate-50 align-top text-xs text-slate-600">
              <tr>
                <th scope="col" className="sticky left-0 z-10 w-24 min-w-24 bg-slate-50 px-3 py-2 font-semibold">
                  항목
                </th>
                {compare.studies.map((study) => {
                  const e = byRef.get(study.ref);
                  return (
                    <th key={study.ref} scope="col" className="min-w-56 border-l border-slate-200 px-3 py-2 font-normal">
                      <span className="block font-semibold text-navy-800">[{study.ref}]</span>
                      <span className="block font-semibold text-slate-900">{e?.title ?? "자료 정보 없음"}</span>
                      <span className="block text-slate-500">
                        {[e?.authors, e?.year].filter(Boolean).join(" · ") || "저자·연도 정보 없음"}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="align-top">
              {compare.studies[0]?.rows.map((row, rowIndex) => (
                <tr key={row.key} className="border-t border-slate-200">
                  <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                    {row.label}
                  </th>
                  {compare.studies.map((study) => {
                    const claim = study.rows[rowIndex]?.claim;
                    return (
                      <td key={study.ref} className="border-l border-slate-100 px-3 py-2">
                        {claim ? (
                          <ClaimList claims={[claim]} />
                        ) : (
                          <span className="text-sm italic text-slate-400">{NOT_FOUND_TEXT}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">{compare.sections.complementarity.label}</h3>
        <ClaimList claims={compare.sections.complementarity.claims} />
      </section>
    </div>
  );
}

const TREND_VERDICT_NOTICE: Record<Exclude<TrendVerdict, "analyzed">, string> = {
  insufficient: `${TREND_INSUFFICIENT_TEXT}. AI가 선택한 자료에서 동향을 분석할 근거를 찾지 못했습니다.`,
  ungrounded: `${TREND_INSUFFICIENT_TEXT}. AI가 분석 내용을 내놓았지만 확인 가능한 근거 자료 번호가 하나도 없어, 앱이 근거 부족으로 판정했습니다. 아래 내용은 참고하지 마세요.`,
};

function KeywordChips({ keywords }: { keywords: { keyword: string; count: number }[] }) {
  if (keywords.length === 0) return <span className="text-xs text-slate-400">등록된 키워드 없음</span>;
  return (
    <ul className="flex flex-wrap gap-1">
      {keywords.map((k) => (
        <li key={k.keyword} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
          {k.keyword} <span className="tabular-nums text-slate-400">{k.count}</span>
        </li>
      ))}
    </ul>
  );
}

/** ③ 연구 동향 결과: 범위·제한 안내 → 흐름 요약 → 연도 분포(집계) → 시기별 동향 → 키워드·주제·방법 변화 → 향후 방향. */
// 다음 연구 단계로 넘어가는 링크(동향→공백→연구 질문, 요약→비교)의 공통 모양
const NEXT_STEP_LINK_CLASS =
  "self-start rounded-lg border border-navy-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-800 transition-colors hover:bg-navy-50";

function TrendView({
  trend,
  analysisId,
}: {
  trend: NonNullable<ReturnType<typeof readTrendResult>>;
  analysisId: string;
}) {
  const { data, sections } = trend;
  const dim = trend.verdict === "ungrounded" ? "opacity-70" : "";
  const card = `flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 ${dim}`;
  const sub = (key: keyof typeof sections) => (
    <div className="flex flex-col gap-2">
      <h4 className="text-xs font-semibold text-slate-600">{sections[key].label}</h4>
      <ClaimList claims={sections[key].claims} />
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
        이 분석은 {data.scope.label}에 등록된 자료 {data.counts.scope}건 가운데 {data.counts.analyzed}건을
        읽은 결과입니다. 해당 분야 전체의 연구 동향을 대표하지 않으며, 키워드가 자주 나온다는 것만으로 분야
        전체의 흐름이라고 볼 수 없습니다.
      </div>
      {data.limitations.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <h3 className="text-sm font-semibold text-amber-900">일반화 제한</h3>
          <ul className="mt-1.5 list-disc pl-5 text-sm text-amber-900">
            {data.limitations.map((note, i) => (
              <li key={i}>{note}</li>
            ))}
          </ul>
        </section>
      )}
      {trend.verdict !== "analyzed" && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-900">
          {TREND_VERDICT_NOTICE[trend.verdict]}
        </div>
      )}

      <section
        className={`flex flex-col gap-2 rounded-xl border bg-white p-4 ${
          trend.verdict === "analyzed" ? "border-navy-200" : "border-slate-200"
        } ${dim}`}
      >
        <h3 className="text-sm font-semibold text-slate-900">전체 연구 흐름 요약</h3>
        <ClaimList claims={sections.overall.claims} />
      </section>

      <section className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900">
          연도별 자료 분포 <span className="text-xs font-normal text-slate-400">· 자료 수 집계(AI 분석 아님)</span>
        </h3>
        <TrendYearChart distribution={data.distribution} totalLabel="분석 범위 자료" partLabel="분석에 사용한 자료" />
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">시기별 연구 동향</h3>
        {trend.periods.length === 0 ? (
          <p className="text-sm text-slate-500">발행 연도가 있는 자료가 없어 시기를 나누지 않았습니다.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {trend.periods.map((period) => (
              <li key={period.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="font-semibold text-slate-900">{period.label}</span>
                  <span className="text-xs text-slate-500">
                    자료 {period.refs.length}건{period.refs.length > 0 && ` · ${period.refs.map((r) => `[${r}]`).join(" ")}`}
                  </span>
                </div>
                {Object.entries(period.claims).map(([key, row]) => (
                  <div key={key} className="flex flex-col gap-1.5">
                    <h4 className="text-xs font-semibold text-slate-600">{row.label}</h4>
                    <ClaimList claims={row.claims} />
                  </div>
                ))}
                <div className="flex flex-col gap-1 border-t border-dashed border-slate-200 pt-2">
                  <span className="text-[11px] text-slate-400">이 시기 자료에 등록된 키워드(자료 수, 앱 집계)</span>
                  <KeywordChips keywords={period.keywords} />
                </div>
              </li>
            ))}
          </ol>
        )}
        {data.noYearRefs.length > 0 && (
          <p className="text-xs text-slate-500">
            발행 연도가 없는 자료 {data.noYearRefs.map((r) => `[${r}]`).join(" ")}는 시기별 분석에서 제외하고 전체
            흐름 분석에만 사용했습니다.
          </p>
        )}
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">주요 키워드 변화</h3>
        <ClaimList claims={sections.keywordChange.claims} />
        <div className="flex flex-col gap-1 border-t border-dashed border-slate-200 pt-2">
          <span className="text-[11px] text-slate-400">분석 자료 전체에 등록된 키워드(자료 수, 앱 집계)</span>
          <KeywordChips keywords={data.keywords} />
        </div>
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">연구 주제 변화</h3>
        {sub("topicChange")}
        {sub("recurringTopics")}
        {sub("emergingTopics")}
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">연구 방법의 변화</h3>
        <ClaimList claims={sections.methodChange.claims} />
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">{sections.commonFeatures.label}</h3>
        <ClaimList claims={sections.commonFeatures.claims} />
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">향후 연구 방향과 시사점</h3>
        <ClaimList claims={sections.futureDirections.claims} />
        {trend.verdict === "analyzed" && (
          <Link
            href={`/analysis?kind=gap&from=${encodeURIComponent(analysisId)}`}
            className={NEXT_STEP_LINK_CLASS}
          >
            이 범위로 연구 공백 분석하기 →
          </Link>
        )}
      </section>

      {data.excluded.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900">분석에서 제외된 자료 {data.excluded.length}건</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {data.excluded.map((x) => (
              <li key={x.materialId} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium text-slate-800">{x.title || "(제목 없음)"}</span>
                <span className="text-xs text-slate-500">
                  {x.year || "연도 없음"} · {TREND_EXCLUSION_LABEL[x.reason] ?? x.reason}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const GAP_VERDICT_NOTICE: Record<Exclude<GapVerdict, "analyzed">, string> = {
  insufficient: `${GAP_INSUFFICIENT_TEXT}. AI가 선택한 자료에서 공백을 판단할 근거를 찾지 못했습니다.`,
  ungrounded: `${GAP_INSUFFICIENT_TEXT}. AI가 분석 내용을 내놓았지만 확인 가능한 근거 자료 번호가 하나도 없어, 앱이 근거 부족으로 판정했습니다. 아래 내용은 참고하지 마세요.`,
};

// 원문에서 확인된 사실(실선·초록)과 AI 추론(점선·보라), 사용자 메모 기반(점선·주황)을 눈으로 구분한다.
const GAP_BASIS_STYLE: Record<GapBasis, { box: string; badge: string }> = {
  fact: { box: "border-l-4 border-emerald-400 bg-white", badge: "bg-emerald-100 text-emerald-800" },
  inference: { box: "border border-dashed border-navy-300 bg-navy-50/50", badge: "bg-navy-100 text-navy-900" },
  memo: { box: "border border-dashed border-amber-300 bg-amber-50/50", badge: "bg-amber-100 text-amber-800" },
};

function GapClaimList({ claims }: { claims: GapStoredClaim[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {claims.map((claim, i) => {
        if (claim.text === NOT_FOUND_TEXT) {
          return (
            <li key={i} className="text-sm italic text-slate-400">
              {NOT_FOUND_TEXT}
            </li>
          );
        }
        const style = GAP_BASIS_STYLE[claim.meta.basis] ?? GAP_BASIS_STYLE.inference;
        return (
          <li key={i} className={`flex flex-col gap-1.5 rounded-lg px-3 py-2 ${style.box}`}>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              <span className={`rounded px-1.5 py-0.5 ${style.badge}`}>{GAP_BASIS_LABEL[claim.meta.basis]}</span>
              {claim.meta.label && (
                <span className="rounded border border-navy-300 bg-white px-1.5 py-0.5 text-navy-800">
                  {claim.meta.label}
                </span>
              )}
              {claim.meta.flags.map((flag) => (
                <span key={flag} className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-700">
                  ⚠ {GAP_FLAG_LABEL[flag]}
                </span>
              ))}
            </div>
            <ul>
              <ClaimItem claim={claim} />
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

/** ④ 연구 공백 결과: 범위·판단 제한 → 사실/추론 범례 → 주요 연구 영역 → 한계 → 논의 차이 → 적게 다뤄진 영역 → 공백 후보 → 탐색 가능성. */
function GapView({
  gap,
  analysisId,
}: {
  gap: NonNullable<ReturnType<typeof readGapResult>>;
  analysisId: string;
}) {
  const { data, sections, basisCounts } = gap;
  const dim = gap.verdict === "ungrounded" ? "opacity-70" : "";
  const card = `flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 ${dim}`;
  const inferCard = `flex flex-col gap-2 rounded-xl border border-navy-200 bg-white p-4 ${dim}`;
  // 자료가 적다는 안내(gapLimitations의 첫 줄)는 위 배너로 따로 보여 준다.
  const otherNotes = data.fewMaterials ? data.limitations.slice(1) : data.limitations;
  const sub = (key: keyof typeof sections) => (
    <div className="flex flex-col gap-2">
      <h4 className="text-xs font-semibold text-slate-600">{sections[key].label}</h4>
      <GapClaimList claims={sections[key].claims} />
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
        이 분석은 {data.scope.label}에 등록된 자료 {data.counts.scope}건 가운데 {data.counts.analyzed}건의 초록·본문
        발췌를 읽은 결과입니다. 아래의 공백은 모두 &lsquo;{GAP_SCOPE_PHRASE}&rsquo;이며, 등록된 자료에서 다루지
        않았다고 해서 학계 전체에서 연구되지 않았다는 뜻은 아닙니다. 초록·발췌에 없는 내용도 원문 전체에서는
        다뤘을 수 있습니다.
      </div>
      {data.fewMaterials && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-900">
          분석에 사용한 자료가 {data.counts.analyzed}건으로 적어 연구 공백을 판단하기 어렵습니다. 아래 내용은 참고용
          후보로만 보세요.
        </div>
      )}
      {otherNotes.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <h3 className="text-sm font-semibold text-amber-900">판단 제한</h3>
          <ul className="mt-1.5 list-disc pl-5 text-sm text-amber-900">
            {otherNotes.map((note, i) => (
              <li key={i}>{note}</li>
            ))}
          </ul>
        </section>
      )}
      {gap.verdict !== "analyzed" && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-900">
          {GAP_VERDICT_NOTICE[gap.verdict]}
        </div>
      )}

      <section className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900">내용의 성격 구분</h3>
        <ul className="grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-3">
          {(["fact", "inference", "memo"] as const).map((basis) => (
            <li key={basis} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 ${GAP_BASIS_STYLE[basis].box}`}>
              <span className={`rounded px-1.5 py-0.5 font-semibold ${GAP_BASIS_STYLE[basis].badge}`}>
                {GAP_BASIS_LABEL[basis]}
              </span>
              <span className="tabular-nums text-slate-600">{basisCounts[basis]}건</span>
            </li>
          ))}
        </ul>
        <p className="text-[11px] leading-relaxed text-slate-400">
          &lsquo;원문에서 확인&rsquo;은 근거 번호와 원문 인용이 함께 확인된 내용입니다. 공백·검토 영역과 원문 인용이
          확인되지 않은 내용은 &lsquo;AI 추론&rsquo;으로 표시하고 &lsquo;탐색 가능성&rsquo; 또는 &lsquo;추가 검토
          필요&rsquo;를 붙였습니다.
        </p>
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">기존 연구의 주요 연구 영역</h3>
        {sub("commonTopics")}
        {sub("recurringApproaches")}
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">기존 연구의 한계</h3>
        <p className="text-[11px] text-slate-400">자료에서 실제로 확인되는 한계만 &lsquo;원문에서 확인&rsquo;으로 표시합니다.</p>
        {sub("scopeLimits")}
        {sub("methodLimits")}
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">{sections.disagreements.label}</h3>
        <GapClaimList claims={sections.disagreements.claims} />
      </section>

      <section className={inferCard}>
        <h3 className="text-sm font-semibold text-slate-900">
          상대적으로 적게 다뤄진 영역 <span className="text-xs font-normal text-navy-700">· 등록된 자료 안에서의 비교</span>
        </h3>
        <GapClaimList claims={sections.underexplored.claims} />
      </section>

      <section className={`flex flex-col gap-2 rounded-xl border-2 border-dashed border-navy-300 bg-navy-50/30 p-4 ${dim}`}>
        <h3 className="text-sm font-semibold text-navy-950">연구 공백 후보</h3>
        <p className="text-[11px] font-medium text-navy-800">{GAP_SCOPE_PHRASE} · AI 추론</p>
        <GapClaimList claims={sections.gapCandidates.claims} />
        {gap.verdict === "analyzed" && (
          <Link
            href={`/analysis?kind=research-question&from=${encodeURIComponent(analysisId)}`}
            className={NEXT_STEP_LINK_CLASS}
          >
            이 범위로 연구 질문 제안하기 →
          </Link>
        )}
      </section>

      <section className={inferCard}>
        <h3 className="text-sm font-semibold text-slate-900">후속 연구 탐색 가능성 · {sections.needsReview.label}</h3>
        <GapClaimList claims={sections.needsReview.claims} />
      </section>

      {data.excluded.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900">분석에서 제외된 자료 {data.excluded.length}건</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {data.excluded.map((x) => (
              <li key={x.materialId} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium text-slate-800">{x.title || "(제목 없음)"}</span>
                <span className="text-xs text-slate-500">
                  {x.year || "연도 없음"} · {TREND_EXCLUSION_LABEL[x.reason] ?? x.reason}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const RQ_VERDICT_NOTICE: Record<Exclude<RqVerdict, "analyzed">, string> = {
  insufficient: `${RQ_INSUFFICIENT_TEXT}. AI가 선택한 자료에서 연구 질문을 도출할 근거를 찾지 못했습니다.`,
  ungrounded: `${RQ_INSUFFICIENT_TEXT}. AI가 제안을 내놓았지만 확인 가능한 근거 자료 번호가 하나도 없어, 앱이 근거 부족으로 판정했습니다. 아래 내용은 참고하지 마세요.`,
};

// 자료에서 확인된 내용(실선·초록)과 AI 제안(점선·보라), 사용자 메모 기반(점선·주황)을 눈으로 구분한다.
const RQ_BASIS_STYLE: Record<RqBasis, { box: string; badge: string }> = {
  fact: GAP_BASIS_STYLE.fact,
  suggestion: GAP_BASIS_STYLE.inference,
  memo: GAP_BASIS_STYLE.memo,
};

function RqClaimList({ claims }: { claims: RqStoredClaim[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {claims.map((claim, i) => {
        if (claim.text === NOT_FOUND_TEXT) {
          return (
            <li key={i} className="text-sm italic text-slate-400">
              {NOT_FOUND_TEXT}
            </li>
          );
        }
        const style = RQ_BASIS_STYLE[claim.meta.basis] ?? RQ_BASIS_STYLE.suggestion;
        return (
          <li key={i} className={`flex min-w-0 flex-col gap-1.5 rounded-lg px-3 py-2 ${style.box}`}>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              <span className={`rounded px-1.5 py-0.5 ${style.badge}`}>{RQ_BASIS_LABEL[claim.meta.basis]}</span>
              {claim.meta.needsReview && (
                <span className="rounded border border-amber-300 bg-white px-1.5 py-0.5 text-amber-800">
                  {RQ_NEEDS_REVIEW_LABEL}
                </span>
              )}
              {claim.meta.flags.map((flag) => (
                <span key={flag} className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-700">
                  ⚠ {RQ_FLAG_LABEL[flag]}
                </span>
              ))}
            </div>
            <ul>
              <ClaimItem claim={claim} />
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

/** ⑤ 연구 질문·후속 연구 결과: 범위·제한 → 성격 범례 → 핵심 주제 → 질문 후보 카드 → 후속 방향 → 추가 자료. */
function ResearchQuestionView({ rq }: { rq: NonNullable<ReturnType<typeof readResearchQuestionResult>> }) {
  const { data, sections, questions, basisCounts, reviewCount } = rq;
  const dim = rq.verdict === "ungrounded" ? "opacity-70" : "";
  const card = `flex min-w-0 flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 ${dim}`;
  const suggestCard = `flex min-w-0 flex-col gap-2 rounded-xl border border-navy-200 bg-white p-4 ${dim}`;
  const otherNotes = data.fewMaterials ? data.limitations.slice(1) : data.limitations;
  // 제목 "연구 공백: <범위>"에서 범위만 보여 줘 '연구 공백'이 겹치지 않게 한다(「」도 한 번만).
  const gapTitle = !data.linkedGap
    ? ""
    : data.linkedGap.title.startsWith("연구 공백: ")
      ? `${data.linkedGap.title.slice("연구 공백: ".length)} 범위의`
      : data.linkedGap.title.includes("「")
        ? data.linkedGap.title
        : `「${data.linkedGap.title}」`;

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
        이 결과는 {data.scope.label}에 등록된 자료 {data.counts.scope}건 가운데 {data.counts.analyzed}건의 초록·본문
        발췌를 바탕으로 한 제안입니다. 연구 질문·학술적 의의·연구 가능성·방법론은 AI의 제안이며 확정된 평가가
        아닙니다. 자료에 없는 선행연구는 근거로 쓰지 않았습니다.
      </div>
      {data.fewMaterials && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-900">
          분석에 사용한 자료가 {data.counts.analyzed}건으로 적어 연구 질문의 근거가 제한적입니다. 제안은 참고용으로만
          보세요.
        </div>
      )}
      {otherNotes.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <h3 className="text-sm font-semibold text-amber-900">제안 제한</h3>
          <ul className="mt-1.5 list-disc pl-5 text-sm text-amber-900">
            {otherNotes.map((note, i) => (
              <li key={i}>{note}</li>
            ))}
          </ul>
        </section>
      )}
      {rq.verdict !== "analyzed" && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-900">
          {RQ_VERDICT_NOTICE[rq.verdict]}
        </div>
      )}
      {data.linkedGap && (
        <p className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-xs text-navy-950">
          {data.linkedGap.used
            ? `${gapTitle} 연구 공백 분석 결과(공백 후보)를 질문 방향을 잡는 데 참고했습니다(AI 추론이며 근거로 쓰지 않음).`
            : `${gapTitle} 연구 공백 분석 결과를 연결했지만 참고하지 않았습니다.`}{" "}
          <Link
            href={`/analysis?open=${encodeURIComponent(data.linkedGap.id)}#analysis-result`}
            className="font-medium underline underline-offset-2"
          >
            공백 분석 열기
          </Link>
        </p>
      )}

      <section className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900">내용의 성격 구분</h3>
        <ul className="grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
          {(["fact", "suggestion", "memo"] as const).map((basis) => (
            <li key={basis} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 ${RQ_BASIS_STYLE[basis].box}`}>
              <span className={`rounded px-1.5 py-0.5 font-semibold ${RQ_BASIS_STYLE[basis].badge}`}>
                {RQ_BASIS_LABEL[basis]}
              </span>
              <span className="tabular-nums text-slate-600">{basisCounts[basis]}건</span>
            </li>
          ))}
          <li className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2">
            <span className="rounded border border-amber-300 px-1.5 py-0.5 font-semibold text-amber-800">
              {RQ_NEEDS_REVIEW_LABEL}
            </span>
            <span className="tabular-nums text-slate-600">{reviewCount}건</span>
          </li>
        </ul>
        <p className="text-[11px] leading-relaxed text-slate-400">
          &lsquo;자료에서 확인&rsquo;은 근거 번호와 원문 인용이 함께 확인된 내용입니다. 근거 번호가 없거나 확인이 필요한
          제안, 확정적인 표현이나 한계가 빠진 방법론에는 &lsquo;{RQ_NEEDS_REVIEW_LABEL}&rsquo;를 붙였습니다.
        </p>
      </section>

      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">{sections.coreTopics.label}</h3>
        <RqClaimList claims={sections.coreTopics.claims} />
      </section>

      <section className="flex min-w-0 flex-col gap-3" aria-labelledby="rq-questions-title">
        <h3 id="rq-questions-title" className="text-sm font-semibold text-slate-900">
          연구 질문 후보 {questions.length}개 <span className="text-xs font-normal text-navy-700">· AI 제안</span>
        </h3>
        {questions.length === 0 && (
          <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">제안된 연구 질문이 없습니다.</p>
        )}
        {questions.map((q) => (
          <article
            key={q.id}
            className={`flex min-w-0 flex-col gap-3 rounded-xl border-2 border-dashed border-navy-300 bg-navy-50/30 p-4 ${dim}`}
          >
            <header className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                <span className="rounded bg-navy-700 px-1.5 py-0.5 text-white">{q.id}</span>
                {q.needsReview && (
                  <span className="rounded border border-amber-300 bg-white px-1.5 py-0.5 text-amber-800">
                    {RQ_NEEDS_REVIEW_LABEL}
                  </span>
                )}
              </div>
              {q.question && <RqClaimList claims={[q.question]} />}
            </header>
            {(["background", "evidence", "significance", "feasibility"] as const).map((key) => (
              <div key={key} className="flex min-w-0 flex-col gap-1.5">
                <h4 className="text-xs font-semibold text-slate-600">{q.fields[key].label}</h4>
                <RqClaimList claims={q.fields[key].claims} />
              </div>
            ))}
            <div className="flex min-w-0 flex-col gap-1.5">
              <h4 className="text-xs font-semibold text-slate-600">연구 방법론 제안 (적합한 이유와 한계)</h4>
              {q.methods.length === 0 ? (
                <p className="text-sm italic text-slate-400">{NOT_FOUND_TEXT}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {q.methods.map((m, i) => (
                    <li key={i} className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-slate-200 bg-white p-3">
                      <span className="text-sm font-semibold text-slate-900">{m.name}</span>
                      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="flex min-w-0 flex-col gap-1">
                          <span className="text-[11px] font-semibold text-emerald-700">적합한 이유</span>
                          {m.fit && <RqClaimList claims={[m.fit]} />}
                        </div>
                        <div className="flex min-w-0 flex-col gap-1">
                          <span className="text-[11px] font-semibold text-rose-700">한계</span>
                          {m.limits && <RqClaimList claims={[m.limits]} />}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <h4 className="text-xs font-semibold text-slate-600">{q.fields.review.label}</h4>
              <RqClaimList claims={q.fields.review.claims} />
            </div>
          </article>
        ))}
      </section>

      <section className={suggestCard}>
        <h3 className="text-sm font-semibold text-slate-900">
          {sections.futureDirections.label} <span className="text-xs font-normal text-navy-700">· AI 제안</span>
        </h3>
        <RqClaimList claims={sections.futureDirections.claims} />
      </section>

      <section className={suggestCard}>
        <h3 className="text-sm font-semibold text-slate-900">{sections.additionalNeeds.label}</h3>
        <RqClaimList claims={sections.additionalNeeds.claims} />
      </section>

      {data.dropped.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900">중복·개수 초과로 제외한 제안 {data.dropped.length}건</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-slate-600">
            {data.dropped.map((d, i) => (
              <li key={i} className="break-words">
                <span className="text-xs text-slate-400">
                  [{d.kind === "question" ? "연구 질문" : "후속 연구 방향"} · {d.reason === "duplicate" ? "중복" : "개수 초과"}]
                </span>{" "}
                {d.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.excluded.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900">분석에서 제외된 자료 {data.excluded.length}건</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {data.excluded.map((x) => (
              <li key={x.materialId} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium text-slate-800">{x.title || "(제목 없음)"}</span>
                <span className="text-xs text-slate-500">
                  {x.year || "연도 없음"} · {TREND_EXCLUSION_LABEL[x.reason] ?? x.reason}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default function AnalysisResult({
  analysis,
  existingMaterialIds,
}: {
  analysis: AiAnalysis;
  existingMaterialIds: Set<string>;
}) {
  // 기록의 분석 종류와 결과 형식이 모두 맞을 때만 그 화면으로 연다(종류가 다른 기록이 잘못 열리지 않게).
  const k = analysis.kind;
  const sections = k === "summary" ? readSummarySections(analysis.result) : null;
  const qa = k === "qa" ? readQaResult(analysis.result) : null;
  const compare = k === "compare" ? readCompareResult(analysis.result) : null;
  const trend = k === "trend" ? readTrendResult(analysis.result) : null;
  const gap = k === "gap" ? readGapResult(analysis.result) : null;
  const rq = k === "research-question" ? readResearchQuestionResult(analysis.result) : null;
  // Q&A 기록은 결과가 없어도(실패 등) 질문을 보여 준다.
  const question = qa?.question || (analysis.kind === "qa" ? analysis.request : "");

  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
            {AI_ANALYSIS_KIND_LABEL[analysis.kind]}
          </span>
          <span className={`rounded-md px-2 py-0.5 font-medium ${ANALYSIS_STATUS_CLASS[analysis.status]}`}>
            {AI_ANALYSIS_STATUS_LABEL[analysis.status]}
          </span>
          <span className="text-slate-400">{formatDateTime(analysis.createdAt)}</span>
          {analysis.model && <span className="text-slate-400">· {analysis.model}</span>}
        </div>
        <h2 className="text-lg font-semibold text-slate-900">{analysis.title}</h2>
        {question && (
          <div className="mt-2 rounded-lg border-l-4 border-navy-300 bg-navy-50/60 px-3 py-2">
            <p className="text-[11px] font-semibold text-navy-800">질문</p>
            <p className="whitespace-pre-wrap text-sm text-slate-800">{question}</p>
          </div>
        )}
        {analysis.kind === "qa" && (
          <p className="text-xs text-slate-400">근거 자료 {analysis.evidence.length}건으로 답변</p>
        )}
        {analysis.kind === "compare" && (
          <p className="text-xs text-slate-400">
            자료 {analysis.evidence.length}건 비교
            {analysis.excludedMaterialIds.length > 0 &&
              ` · 길이 제한으로 ${analysis.excludedMaterialIds.length}건은 비교에서 제외됨`}
          </p>
        )}
        {(analysis.kind === "trend" || analysis.kind === "gap" || analysis.kind === "research-question") && (
          <p className="text-xs text-slate-400">
            분석 범위 자료 {analysis.materialIds.length}건 · 분석에 사용 {analysis.evidence.length}건
            {analysis.excludedMaterialIds.length > 0 && ` · 제외 ${analysis.excludedMaterialIds.length}건`}
          </p>
        )}
      </header>

      {analysis.status === "failed" && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          분석에 실패했습니다: {analysis.errorMessage || "알 수 없는 오류"}
        </div>
      )}
      {analysis.status === "pending" && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          아직 결과가 없는 기록입니다.
        </div>
      )}

      {analysis.result && (
        <>
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
            AI 분석 결과는 참고용입니다. {CITATION_DISCLAIMER} &lsquo;{CLAIM_STATUS_LABEL["needs-check"]}&rsquo;·
            &lsquo;{CLAIM_STATUS_LABEL.unverifiable}&rsquo; 표시가 있는 내용은 특히 주의하세요.
          </div>

          {rq ? (
            <ResearchQuestionView rq={rq} />
          ) : gap ? (
            <GapView gap={gap} analysisId={analysis.id} />
          ) : trend ? (
            <TrendView trend={trend} analysisId={analysis.id} />
          ) : compare ? (
            <CompareView compare={compare} evidence={analysis.evidence} />
          ) : qa ? (
            <div className="flex flex-col gap-3">
              {qa.verdict !== "answered" && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-900">
                  {QA_VERDICT_NOTICE[qa.verdict]}
                </div>
              )}
              {qa.sections
                .filter((section) => section.key === "answer" || section.claims.length > 0)
                .map((section) => (
                  <section
                    key={section.key}
                    className={`flex flex-col gap-2 rounded-xl border bg-white p-4 ${
                      section.key === "answer" && qa.verdict === "answered"
                        ? "border-navy-200"
                        : "border-slate-200"
                    } ${qa.verdict === "ungrounded" ? "opacity-70" : ""}`}
                  >
                    <h3 className="text-sm font-semibold text-slate-900">{section.label}</h3>
                    <ul className="flex flex-col gap-3">
                      {section.claims.map((claim, i) =>
                        claim.text === QA_INSUFFICIENT_TEXT ? (
                          <li key={i} className="text-sm font-medium text-amber-800">
                            {QA_INSUFFICIENT_TEXT}
                          </li>
                        ) : (
                          <ClaimItem key={i} claim={claim} />
                        )
                      )}
                    </ul>
                  </section>
                ))}
            </div>
          ) : sections ? (
            <div className="flex flex-col gap-3">
              {sections.map((section) => (
                <section
                  key={section.key}
                  className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4"
                >
                  <h3 className="text-sm font-semibold text-slate-900">{section.label}</h3>
                  <ul className="flex flex-col gap-3">
                    {section.claims.map((claim, i) => (
                      <ClaimItem key={i} claim={claim} />
                    ))}
                  </ul>
                </section>
              ))}
              {analysis.materialIds[0] && existingMaterialIds.has(analysis.materialIds[0]) && (
                <Link
                  href={`/analysis?kind=compare&material=${encodeURIComponent(analysis.materialIds[0])}`}
                  className={NEXT_STEP_LINK_CLASS}
                >
                  이 자료를 포함해 다른 자료와 비교하기 →
                </Link>
              )}
            </div>
          ) : (
            // 다른 형식(옛 기록 등)은 본문과 주장 목록을 그대로 보여 준다.
            <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
              {analysis.result.summary && (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                  {analysis.result.summary}
                </p>
              )}
              <ul className="flex flex-col gap-3">
                {analysis.result.claims.map((claim, i) => (
                  <ClaimItem key={i} claim={claim} />
                ))}
              </ul>
            </section>
          )}

          {analysis.result.insufficientEvidence.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-slate-900">
                {qa || compare || trend || gap || rq ? "근거가 부족하거나 확인할 수 없는 내용" : "근거가 부족했던 점"}
              </h3>
              <ul className="mt-2 list-disc pl-5 text-sm text-slate-600">
                {analysis.result.insufficientEvidence.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900">근거 자료 정보</h3>
        {analysis.evidence.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">기록된 근거 자료가 없습니다.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {analysis.evidence.map((e) => (
              <li key={e.ref} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-semibold text-navy-800">[{e.ref}]</span>
                {existingMaterialIds.has(e.materialId) ? (
                  <Link
                    href={`/library?open=${encodeURIComponent(e.materialId)}`}
                    className="font-medium text-slate-900 hover:text-navy-700 hover:underline"
                  >
                    {e.title}
                  </Link>
                ) : (
                  <span className="font-medium text-slate-900">
                    {e.title} <span className="text-xs text-slate-400">(현재 삭제된 자료)</span>
                  </span>
                )}
                <span className="text-slate-500">
                  {[e.authors, e.year].filter(Boolean).join(" · ") || "저자·연도 정보 없음"}
                </span>
                {e.truncated && (
                  <span className="text-xs text-amber-700">길이 제한으로 일부만 분석에 사용됨</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-slate-400">
          제목·저자는 AI 응답이 아니라 분석 당시 등록된 원본 자료 정보입니다.
        </p>
      </section>
    </article>
  );
}
