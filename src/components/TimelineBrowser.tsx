"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { TYPE_COLOR } from "@/lib/dashboard";
import {
  MATERIAL_STATUS_LABEL,
  MATERIAL_TYPE_LABEL,
  materialYear,
} from "@/lib/materials";
import type { ResearchMaterial } from "@/lib/types";

export type TimelineItem = Pick<
  ResearchMaterial,
  | "id"
  | "projectId"
  | "title"
  | "authors"
  | "year"
  | "materialType"
  | "relevance"
  | "status"
  | "createdAt"
> & { projectName: string | null };

type RelevanceFilter = "" | "3+" | "4+";
type Order = "asc" | "desc";

const SELECT_CLASS =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100";
const BAR_COLOR = "#4f46e5"; // 앱 강조색(indigo-600), 대시보드 막대와 같은 색
const MAX_YEAR_SPAN = 60; // 빈 해까지 모두 그릴 최대 연도 범위

// 관련도 4~5점은 논문 핵심 자료 후보로 따로 표시한다(점 + 글자, 색만으로 구분하지 않음).
function isKeyMaterial(item: TimelineItem): boolean {
  return item.relevance !== null && item.relevance >= 4;
}

/**
 * 타임라인: 연구 자료를 발행 연도 순으로 펼쳐, 선행연구가 몰린 시기와 비어 있는 시기를 보여 준다.
 * 위쪽 연도별 막대를 누르면 아래 목록의 그 해로 이동한다. 발행 연도가 없는 자료는 맨 끝에 따로 모은다.
 */
export default function TimelineBrowser({
  items,
  projects,
}: {
  items: TimelineItem[];
  projects: { id: string; name: string }[];
}) {
  const [project, setProject] = useState("");
  const [type, setType] = useState("");
  const [relevance, setRelevance] = useState<RelevanceFilter>("");
  const [order, setOrder] = useState<Order>("asc");

  const filtered = useMemo(
    () =>
      items.filter((item) => {
        if (project && item.projectId !== project) return false;
        if (type && item.materialType !== type) return false;
        if (relevance === "3+" && (item.relevance ?? 0) < 3) return false;
        if (relevance === "4+" && (item.relevance ?? 0) < 4) return false;
        return true;
      }),
    [items, project, type, relevance]
  );

  const { years, byYear, noYear, firstYear, lastYear } = useMemo(() => {
    const groups = new Map<string, TimelineItem[]>();
    const withoutYear: TimelineItem[] = [];
    for (const item of filtered) {
      const year = materialYear(item);
      if (!year) {
        withoutYear.push(item);
        continue;
      }
      groups.set(year, [...(groups.get(year) ?? []), item]);
    }
    for (const list of groups.values()) {
      list.sort((a, b) => a.title.localeCompare(b.title, "ko"));
    }
    const sorted = [...groups.keys()].sort();
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    // 첫 해부터 마지막 해까지 빠짐없이 나열해 자료가 없는 해(빈 시기)도 막대 자리로 보이게 한다.
    // 범위가 너무 넓으면(오타로 1066년 등) 막대가 수백 개가 되므로 자료가 있는 해만 보여 준다.
    let range: string[] = [];
    if (first && last) {
      if (Number(last) - Number(first) <= MAX_YEAR_SPAN) {
        for (let y = Number(first); y <= Number(last); y++) range.push(String(y));
      } else {
        range = sorted;
      }
    }
    return {
      years: range,
      byYear: groups,
      noYear: withoutYear,
      firstYear: first,
      lastYear: last,
    };
  }, [filtered]);

  const maxCount = Math.max(...years.map((y) => byYear.get(y)?.length ?? 0), 1);
  const emptyYears = years.filter((y) => !byYear.has(y));
  const listedYears = [...byYear.keys()].sort((a, b) =>
    order === "asc" ? a.localeCompare(b) : b.localeCompare(a)
  );
  const isFiltered = !!(project || type || relevance);

  function scrollToYear(year: string) {
    document
      .getElementById(`year-${year}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function resetFilters() {
    setProject("");
    setType("");
    setRelevance("");
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">타임라인</h1>
        <p className="mt-1 text-sm text-slate-600">
          모은 자료를 발행 연도 순으로 펼쳐 봅니다. 선행연구가 어느 시기에 몰려 있고
          어디가 비어 있는지 확인할 수 있습니다.
        </p>
      </div>

      <section className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-4 sm:p-5">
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
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
          연구 관련도
          <select
            value={relevance}
            onChange={(e) => setRelevance(e.target.value as RelevanceFilter)}
            className={SELECT_CLASS}
          >
            <option value="">전체</option>
            <option value="3+">3점 이상</option>
            <option value="4+">4~5점</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
          목록 순서
          <select
            value={order}
            onChange={(e) => setOrder(e.target.value as Order)}
            className={SELECT_CLASS}
          >
            <option value="asc">오래된 연도부터</option>
            <option value="desc">최근 연도부터</option>
          </select>
        </label>
      </section>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-slate-600">아직 등록된 연구 자료가 없습니다.</p>
          <p className="mt-1 text-sm text-slate-500">
            자료를 등록할 때 &lsquo;발행 연도&rsquo;를 입력하면 타임라인에 나타납니다.
          </p>
          <Link
            href="/projects"
            className="mt-4 inline-block rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500"
          >
            연구 프로젝트로 가기
          </Link>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-slate-600">조건에 맞는 자료가 없습니다.</p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            필터 모두 지우기
          </button>
        </div>
      ) : (
        <>
          <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold text-slate-900">연도별 자료 수</h2>
              <p className="text-xs text-slate-500">
                {isFiltered && `필터 적용 · `}
                {firstYear
                  ? `${firstYear}년 ~ ${lastYear}년 · 자료 ${filtered.length - noYear.length}건`
                  : "발행 연도가 있는 자료 없음"}
                {emptyYears.length > 0 && ` · 자료 없는 해 ${emptyYears.length}개`}
                {noYear.length > 0 && ` · 연도 없음 ${noYear.length}건`}
              </p>
            </div>

            {years.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-sm text-slate-400">
                발행 연도가 적힌 자료가 없습니다. 자료의 &lsquo;발행 연도&rsquo;에 연도를 넣으면
                여기에 나타납니다.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <div className="flex min-w-full items-end gap-1">
                    {years.map((year) => {
                      const count = byYear.get(year)?.length ?? 0;
                      const keyCount = byYear.get(year)?.filter(isKeyMaterial).length ?? 0;
                      return (
                        <button
                          key={year}
                          type="button"
                          disabled={count === 0}
                          onClick={() => scrollToYear(year)}
                          title={`${year}년: ${count}건${keyCount ? ` (관련도 4~5점 ${keyCount}건)` : ""}`}
                          aria-label={`${year}년 자료 ${count}건${count ? ", 목록으로 이동" : ""}`}
                          className="group flex min-w-8 flex-1 flex-col items-center rounded-md pb-1 enabled:cursor-pointer enabled:hover:bg-indigo-50 disabled:cursor-default"
                        >
                          <div className="flex h-36 w-full flex-col items-center justify-end border-b border-slate-300 pt-5">
                            {count > 0 && (
                              <span className="mb-1 text-xs font-semibold tabular-nums text-slate-700">
                                {count}
                              </span>
                            )}
                            <div
                              className="w-full max-w-6 rounded-t-[4px] transition-opacity group-hover:opacity-80"
                              style={{
                                height: count > 0 ? `calc((100% - 1.25rem) * ${count / maxCount})` : 0,
                                backgroundColor: BAR_COLOR,
                              }}
                            />
                          </div>
                          <span
                            className={`mt-1.5 whitespace-nowrap text-[11px] tabular-nums ${
                              count > 0 ? "text-slate-600" : "text-slate-300"
                            }`}
                          >
                            {year}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <p className="text-xs text-slate-400">
                  막대를 누르면 아래 목록의 해당 연도로 이동합니다. 흐린 연도는 자료가 없는 해입니다.
                </p>
              </>
            )}
          </section>

          <ol className="flex flex-col gap-4">
            {listedYears.map((year) => (
              <YearSection key={year} id={`year-${year}`} title={`${year}년`} items={byYear.get(year) ?? []} />
            ))}
            {noYear.length > 0 && (
              <YearSection
                id="year-none"
                title="발행 연도 없음"
                note="발행 연도를 입력하면 해당 연도로 옮겨집니다."
                items={noYear}
              />
            )}
          </ol>
        </>
      )}
    </div>
  );
}

function YearSection({
  id,
  title,
  note,
  items,
}: {
  id: string;
  title: string;
  note?: string;
  items: TimelineItem[];
}) {
  return (
    <li id={id} className="scroll-mt-24 rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-slate-100 px-5 py-3">
        <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        <span className="text-sm text-slate-500">{items.length}건</span>
        {note && <span className="text-xs text-slate-400">{note}</span>}
      </div>
      <ul className="divide-y divide-slate-100">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:gap-4">
            <div className="min-w-0 flex-1">
              <Link
                href={`/library?open=${encodeURIComponent(item.id)}`}
                className="block font-medium text-slate-900 hover:text-indigo-600 hover:underline"
              >
                {item.title}
              </Link>
              <p className="truncate text-xs text-slate-500">
                {[item.authors, item.year, item.projectName].filter(Boolean).join(" · ") ||
                  "저자 정보 없음"}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 text-xs">
              {item.materialType && (
                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-sm"
                    style={{ backgroundColor: TYPE_COLOR[item.materialType] }}
                  />
                  {MATERIAL_TYPE_LABEL[item.materialType]}
                </span>
              )}
              <span className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-700">
                {MATERIAL_STATUS_LABEL[item.status]}
              </span>
              {isKeyMaterial(item) ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 font-semibold text-white">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-white" />
                  관련도 {item.relevance}
                </span>
              ) : (
                <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-indigo-700">
                  관련도 {item.relevance ?? "미평가"}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </li>
  );
}
