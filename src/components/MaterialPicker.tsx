"use client";

import { useMemo, useState } from "react";
import { materialMatchesSearch, type MaterialSearchFields } from "@/lib/materials";

// AI 글쓰기의 '연구 자료 선택' 영역. 프로젝트별 또는 전체 Library에서 검색해 여러 자료를 고른다.
// 선택한 순서대로 근거 번호(M1, M2 …)가 붙는다. 검색 규칙은 Library 화면과 같다.

export interface PickerMaterial extends MaterialSearchFields {
  id: string;
  projectId: string;
  year: string;
  typeLabel: string;
  hasContent: boolean; // 초록·본문 발췌가 있어 근거로 쓸 수 있는지
}

export default function MaterialPicker({
  materials,
  projects,
  selectedIds,
  onChange,
  maxSelected,
  initialProjectId,
  legend = "연구 자료 선택",
  description,
  refLabel,
  idPrefix = "picker",
}: {
  materials: PickerMaterial[];
  projects: { id: string; name: string }[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  maxSelected: number;
  initialProjectId: string;
  /** 제목(기본: 연구 자료 선택) */
  legend?: string;
  /** 설명 문구(기본: AI 글쓰기 안내) */
  description?: string;
  /** 선택한 자료 옆 번호. 기본은 선택한 순서(M1, M2 …). 논문처럼 번호가 따로 정해지면 넘긴다. */
  refLabel?: (id: string, index: number) => string;
  /** 한 화면에 여러 개를 둘 때 입력칸 id가 겹치지 않게 하는 접두어 */
  idPrefix?: string;
}) {
  const labelOf = refLabel ?? ((_id: string, index: number) => `M${index + 1}`);
  const [projectId, setProjectId] = useState(initialProjectId);
  const [query, setQuery] = useState("");

  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const visible = useMemo(
    () =>
      materials.filter(
        (m) => (!projectId || m.projectId === projectId) && materialMatchesSearch(m, query)
      ),
    [materials, projectId, query]
  );
  const selected = selectedIds.map((id) => byId.get(id)).filter((m): m is PickerMaterial => !!m);
  const full = selectedIds.length >= maxSelected;

  function toggle(id: string) {
    if (selectedIds.includes(id)) onChange(selectedIds.filter((x) => x !== id));
    else if (!full) onChange([...selectedIds, id]);
  }

  const meta = (m: PickerMaterial) =>
    [m.authors, m.year, m.typeLabel].filter(Boolean).join(" · ") || "저자·연도 미입력";

  return (
    <fieldset className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <legend className="px-1 text-sm font-medium text-slate-700">
        {legend} <span className="font-normal text-slate-500">(선택 사항)</span>
      </legend>
      <p className="-mt-1 text-xs text-slate-500">
        {description ??
          "자료를 선택하면 그 자료만 근거로 글을 쓰고 문장마다 출처를 표시합니다. 선택하지 않으면 기존 방식으로 초안을 작성합니다."}{" "}
        최대 {maxSelected}건까지 선택할 수 있습니다.
      </p>

      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor={`${idPrefix}-project`}>
          자료 범위
        </label>
        <select
          id={`${idPrefix}-project`}
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100 sm:w-48"
        >
          <option value="">전체 Library</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor={`${idPrefix}-search`}>
          자료 검색
        </label>
        <input
          id={`${idPrefix}-search`}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // 검색창에서 Enter를 눌러도 글쓰기 요청이 제출되지 않게 한다.
            if (e.key === "Enter") e.preventDefault();
          }}
          placeholder="제목·저자·키워드·학술지·DOI 검색"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
        />
      </div>

      {materials.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-3 py-4 text-center text-sm text-slate-500">
          등록된 연구 자료가 없습니다.
        </p>
      ) : visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-3 py-4 text-center text-sm text-slate-500">
          조건에 맞는 자료가 없습니다.
        </p>
      ) : (
        <ul
          aria-label="자료 목록"
          className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white"
        >
          {visible.map((m) => {
            const checked = selectedIds.includes(m.id);
            const order = selectedIds.indexOf(m.id) + 1;
            return (
              <li key={m.id}>
                <label
                  className={`flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm hover:bg-slate-50 ${
                    !checked && full ? "cursor-not-allowed opacity-50" : ""
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && full}
                    onChange={() => toggle(m.id)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-navy-700"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium text-slate-800">
                      {checked && (
                        <span className="mr-1.5 rounded bg-navy-100 px-1.5 py-0.5 text-xs font-semibold text-navy-800">
                          {labelOf(m.id, order - 1)}
                        </span>
                      )}
                      {m.title || "(제목 없음)"}
                    </span>
                    <span className="mt-0.5 block break-words text-xs text-slate-500">
                      {meta(m)}
                      {!projectId && projectName.get(m.projectId) && (
                        <span className="text-slate-400"> · {projectName.get(m.projectId)}</span>
                      )}
                    </span>
                    {!m.hasContent && (
                      <span className="mt-1 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-700">
                        초록·발췌 없음 — 이 자료만으로는 근거가 부족합니다
                      </span>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {selected.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-600">
              선택한 자료 {selected.length}건{" "}
              {!refLabel && <span className="font-normal text-slate-500">(선택한 순서대로 M1, M2 … 번호가 붙습니다)</span>}
            </p>
            <button
              type="button"
              onClick={() => onChange([])}
              className="shrink-0 text-xs font-medium text-slate-500 underline-offset-2 hover:text-rose-600 hover:underline"
            >
              모두 해제
            </button>
          </div>
          <ul aria-label="선택한 자료" className="flex flex-col gap-1.5">
            {selected.map((m, i) => (
              <li
                key={m.id}
                className="flex items-start gap-2 rounded-lg border border-navy-100 bg-white px-3 py-2 text-sm"
              >
                <span className="shrink-0 rounded bg-navy-100 px-1.5 py-0.5 text-xs font-semibold text-navy-800">
                  {labelOf(m.id, i)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-slate-800">{m.title || "(제목 없음)"}</span>
                  <span className="block break-words text-xs text-slate-500">{meta(m)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => toggle(m.id)}
                  aria-label={`${m.title} 선택 해제`}
                  className="shrink-0 rounded px-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </fieldset>
  );
}
