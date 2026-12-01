import type { TrendYearDistribution } from "@/lib/ai/analysis/trendStats";

// 연도별 자료 분포(가로 막대). 자료 수 집계일 뿐 연구 동향 해석이 아니다.
// 서버 화면(분석 결과)과 브라우저 화면(분석 범위 미리보기)이 함께 쓴다.

export default function TrendYearChart({
  distribution,
  totalLabel,
  partLabel,
}: {
  distribution: TrendYearDistribution;
  totalLabel: string; // 예) "분석 범위"
  partLabel: string; // 예) "분석에 사용"
}) {
  const { years, noYear } = distribution;
  const max = Math.max(1, ...years.map((y) => y.total), noYear.total);
  const rows = [
    ...years.map((y) => ({ key: y.year, label: `${y.year}`, total: y.total, part: y.analyzed, muted: false })),
    ...(noYear.total > 0
      ? [{ key: "none", label: "연도 없음", total: noYear.total, part: noYear.analyzed, muted: true }]
      : []),
  ];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-navy-600" /> {partLabel}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-slate-200" /> {totalLabel}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">자료가 없습니다.</p>
      ) : (
        <ul className="flex flex-col gap-1" aria-label="연도별 자료 수">
          {rows.map((row) => (
            <li
              key={row.key}
              className={`grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center gap-2 text-xs ${
                row.muted ? "mt-1 border-t border-dashed border-slate-200 pt-2" : ""
              }`}
            >
              <span className={row.muted ? "text-slate-500" : "font-medium text-slate-700"}>{row.label}</span>
              <span className="relative h-3.5 overflow-hidden rounded bg-slate-100">
                <span
                  className="absolute inset-y-0 left-0 rounded bg-slate-200"
                  style={{ width: `${(row.total / max) * 100}%` }}
                />
                <span
                  className={`absolute inset-y-0 left-0 rounded ${row.muted ? "bg-slate-400" : "bg-navy-600"}`}
                  style={{ width: `${(row.part / max) * 100}%` }}
                />
              </span>
              <span className="text-right tabular-nums text-slate-600">
                {row.part} / {row.total}건
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] leading-relaxed text-slate-400">
        자료 수를 센 것일 뿐이며, 자료 수가 많다고 그 시기의 연구가 활발했다는 뜻은 아닙니다. 연도 없는
        자료는 연도별 분석에서 따로 구분합니다.
      </p>
    </div>
  );
}
