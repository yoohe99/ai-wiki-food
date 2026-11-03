import type { ReactNode } from "react";

// 대시보드 차트. 외부 차트 라이브러리 없이 SVG·HTML로 그린다(서버에서 바로 렌더링).
// 모든 막대·조각에는 마우스를 올리면 값이 보이는 title이 있고, 값은 라벨·범례로도 항상 보인다.

export interface ChartDatum {
  key: string;
  label: string;
  count: number;
  color?: string;
}

const COLUMN_COLOR = "#4f46e5"; // 단일 계열 막대: 앱의 강조색(indigo-600)

export function ChartCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div>
        <h2 className="font-semibold text-slate-900">{title}</h2>
        {description && (
          <p className="mt-0.5 text-xs text-slate-500">{description}</p>
        )}
      </div>
      {children}
    </section>
  );
}

export function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-200 text-sm text-slate-400">
      {message}
    </div>
  );
}

function percent(count: number, total: number): string {
  return total > 0 ? `${Math.round((count / total) * 100)}%` : "0%";
}

/**
 * 도넛 차트 + 범례(유형별 건수·비율). 범례에 모든 값이 적혀 있어 색만으로 구분하지 않는다.
 * 0건인 항목은 도넛에서 빠지지만 범례에는 남아 0건임을 보여 준다.
 */
export function DonutChart({
  data,
  centerLabel,
}: {
  data: ChartDatum[];
  centerLabel: string;
}) {
  const total = data.reduce((sum, d) => sum + d.count, 0);
  const radius = 60;
  const circumference = 2 * Math.PI * radius;
  const visible = data.filter((d) => d.count > 0);
  // 조각 사이 2px 흰 틈. 조각이 하나뿐이면 틈 없이 온전한 원.
  const gap = visible.length > 1 ? 2 : 0;

  // 각 조각의 시작 위치 = 앞 조각들 길이의 합.
  const segments = visible.map((d, index) => {
    const length = (d.count / total) * circumference;
    const before = visible
      .slice(0, index)
      .reduce((sum, prev) => sum + (prev.count / total) * circumference, 0);
    return { ...d, dash: Math.max(length - gap, 0.5), offset: before };
  });

  return (
    <div className="flex flex-col items-center gap-5">
      <svg
        viewBox="0 0 160 160"
        className="h-40 w-40 shrink-0"
        role="img"
        aria-label={`${centerLabel}: ${visible
          .map((d) => `${d.label} ${d.count}건`)
          .join(", ")}`}
      >
        <circle cx="80" cy="80" r={radius} fill="none" stroke="#f1f5f9" strokeWidth="22" />
        <g transform="rotate(-90 80 80)">
          {segments.map((s) => (
            <circle
              key={s.key}
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke={s.color}
              strokeWidth="22"
              strokeDasharray={`${s.dash} ${circumference - s.dash}`}
              strokeDashoffset={-s.offset}
              className="transition-opacity hover:opacity-80"
            >
              <title>{`${s.label}: ${s.count}건 (${percent(s.count, total)})`}</title>
            </circle>
          ))}
        </g>
        <text x="80" y="76" textAnchor="middle" className="fill-slate-900 text-[22px] font-bold">
          {total}
        </text>
        <text x="80" y="96" textAnchor="middle" className="fill-slate-500 text-[11px]">
          {centerLabel}
        </text>
      </svg>

      <ul className="grid w-full grid-cols-1 gap-x-6 gap-y-1.5 text-sm min-[360px]:grid-cols-2">
        {data.map((d) => (
          <li
            key={d.key}
            className={`flex items-center gap-2 ${d.count === 0 ? "text-slate-400" : "text-slate-700"}`}
          >
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ backgroundColor: d.count === 0 ? "#e2e8f0" : d.color }}
            />
            <span className="whitespace-nowrap">{d.label}</span>
            <span className="ml-auto whitespace-nowrap tabular-nums">
              {d.count}건
              <span className="ml-1 text-xs text-slate-400">{percent(d.count, total)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 세로 막대그래프(단일 계열). 막대 위에 값을 적고, 막대는 최대 24px 폭·위쪽 4px 둥근 모서리.
 * 항목이 많으면(연도 등) 차트 안에서만 가로로 스크롤된다.
 */
export function ColumnChart({
  data,
  ariaLabel,
  color = COLUMN_COLOR,
}: {
  data: ChartDatum[];
  ariaLabel: string;
  color?: string;
}) {
  const max = Math.max(...data.map((d) => d.count), 1);
  return (
    <div className="overflow-x-auto">
      <div
        role="img"
        aria-label={`${ariaLabel}: ${data.map((d) => `${d.label} ${d.count}건`).join(", ")}`}
        className="flex min-w-full items-end gap-1"
      >
        {data.map((d) => (
          <div
            key={d.key}
            title={`${d.label}: ${d.count}건`}
            className="group flex min-w-9 flex-1 flex-col items-center"
          >
            {/* 값은 막대 끝 바로 위에 붙는다. 위쪽 여백은 가장 긴 막대의 값 라벨 자리. */}
            <div className="flex h-36 w-full flex-col items-center justify-end border-b border-slate-300 pt-5">
              <span className="mb-1 text-xs font-semibold tabular-nums text-slate-700">
                {d.count}
              </span>
              <div
                className="w-full max-w-6 rounded-t-[4px] transition-opacity group-hover:opacity-80"
                style={{
                  height: d.count > 0 ? `calc((100% - 1.25rem) * ${d.count / max})` : 0,
                  backgroundColor: color,
                }}
              />
            </div>
            <span className="mt-1.5 whitespace-nowrap text-xs text-slate-500">
              {d.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * 프로젝트별 자료 구성을 보여 주는 가로 누적 막대. 조각 사이는 2px 흰 틈.
 * 색만으로 구분하지 않도록 아래에 유형·건수를 글자로 함께 적는다.
 */
export function StackedBar({ data }: { data: ChartDatum[] }) {
  const total = data.reduce((sum, d) => sum + d.count, 0);
  if (total === 0) {
    return <div className="h-2.5 w-full rounded-full bg-slate-100" />;
  }
  return (
    <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-white">
      {data.map((d) => (
        <div
          key={d.key}
          title={`${d.label}: ${d.count}건`}
          className="h-full"
          style={{ width: `${(d.count / total) * 100}%`, backgroundColor: d.color }}
        />
      ))}
    </div>
  );
}
