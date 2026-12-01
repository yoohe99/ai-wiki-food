"use client";

import { useRouter } from "next/navigation";

/**
 * 분석 기록의 프로젝트 필터. 고르면 주소(?project=)를 바꿔 새로고침해도 유지된다.
 * 열어 둔 기록(?open=)과 종류 필터(?history=)는 그대로 둔다.
 */
export default function AnalysisHistoryProjectFilter({
  value,
  projects,
  openId,
  history,
}: {
  value: string;
  projects: { id: string; name: string }[];
  openId: string;
  history: string;
}) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 text-xs text-slate-600">
      <span className="shrink-0 font-medium">프로젝트</span>
      <select
        value={value}
        onChange={(e) => {
          const q = new URLSearchParams();
          if (openId) q.set("open", openId);
          if (history) q.set("history", history);
          if (e.target.value) q.set("project", e.target.value);
          const query = q.toString();
          router.push(`/analysis${query ? `?${query}` : ""}#analysis-history`, { scroll: false });
        }}
        className="max-w-[14rem] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
      >
        <option value="">전체 프로젝트</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        <option value="multi">여러 프로젝트에 걸친 분석</option>
        <option value="none">프로젝트 미지정 분석</option>
      </select>
    </label>
  );
}
