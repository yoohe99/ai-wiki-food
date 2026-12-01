"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import ConfirmDeleteDialog from "@/components/ConfirmDeleteDialog";
import { deleteMaterialAction } from "@/lib/actions";
import {
  MATERIAL_LANGUAGE_LABEL,
  MATERIAL_STATUS_LABEL,
  MATERIAL_TYPE_LABEL,
  materialYear,
  parseMaterialLanguage,
  parseMaterialType,
  biblioSummary,
  doiUrl,
  materialMatchesSearch,
} from "@/lib/materials";
import type { ResearchMaterial } from "@/lib/types";

export interface LibraryItem extends ResearchMaterial {
  projectName: string | null; // null = 연결된 프로젝트가 없음
}

type SortKey = "newest" | "oldest" | "year" | "relevance" | "title";

const SORT_LABEL: Record<SortKey, string> = {
  newest: "최근 등록순",
  oldest: "오래된 등록순",
  year: "발행 연도순 (최신 연도부터)",
  relevance: "연구 관련도 높은 순",
  title: "제목 가나다순",
};

// 주소(?q=...)에 쓰는 키와 같다. 값이 ""이면 "전체".
interface Filters {
  q: string;
  project: string;
  type: string;
  lang: string;
  rel: string; // "1"~"5" 또는 "none"(미평가)
  status: string;
  year: string; // "2023" 같은 네 자리 연도 또는 "none"(연도 없음)
  sort: SortKey;
}

const EMPTY_FILTERS: Filters = {
  q: "",
  project: "",
  type: "",
  lang: "",
  rel: "",
  status: "",
  year: "",
  sort: "newest",
};

const SELECT_CLASS =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100";
const BUTTON_CLASS =
  "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50";
const DELETE_BUTTON_CLASS =
  "rounded-lg border border-navy-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 underline decoration-navy-300 underline-offset-2 transition-colors hover:bg-navy-50";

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

// 주소에서 읽은 값 중 허용된 값만 남긴다(잘못된 주소여도 화면이 깨지지 않게).
function sanitizeFilters(
  query: Record<string, string>,
  projectIds: Set<string>
): Filters {
  const rel = query.rel ?? "";
  const year = query.year ?? "";
  const sort = query.sort ?? "";
  return {
    q: query.q ?? "",
    project: projectIds.has(query.project ?? "") ? query.project : "",
    type: parseMaterialType(query.type) ?? "",
    lang: parseMaterialLanguage(query.lang) ?? "",
    rel: /^[1-5]$/.test(rel) || rel === "none" ? rel : "",
    status: (query.status ?? "") in MATERIAL_STATUS_LABEL ? query.status : "",
    year: /^\d{4}$/.test(year) || year === "none" ? year : "",
    sort: sort in SORT_LABEL ? (sort as SortKey) : "newest",
  };
}

function toQueryString(filters: Filters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value && !(key === "sort" && value === "newest")) {
      params.set(key, value);
    }
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}


function compareItems(sort: SortKey) {
  const newest = (a: LibraryItem, b: LibraryItem) =>
    b.createdAt.localeCompare(a.createdAt);
  return (a: LibraryItem, b: LibraryItem): number => {
    switch (sort) {
      case "oldest":
        return a.createdAt.localeCompare(b.createdAt);
      case "year": {
        // 연도가 없는 자료는 맨 뒤로.
        const ya = materialYear(a) ?? "";
        const yb = materialYear(b) ?? "";
        return yb.localeCompare(ya) || newest(a, b);
      }
      case "relevance":
        // 미평가는 맨 뒤로.
        return (b.relevance ?? 0) - (a.relevance ?? 0) || newest(a, b);
      case "title":
        return a.title.localeCompare(b.title, "ko") || newest(a, b);
      default:
        return newest(a, b);
    }
  };
}

export default function LibraryBrowser({
  items,
  projects,
  initialQuery,
}: {
  items: LibraryItem[];
  projects: { id: string; name: string }[];
  initialQuery: Record<string, string>;
}) {
  const [filters, setFilters] = useState<Filters>(() =>
    sanitizeFilters(initialQuery, new Set(projects.map((p) => p.id)))
  );
  // ?open=자료id 로 들어오면(대시보드의 최근 자료 등) 그 자료의 상세를 펼쳐 둔다.
  const openId = items.some((item) => item.id === initialQuery.open)
    ? initialQuery.open
    : undefined;
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(openId ? [openId] : [])
  );

  useEffect(() => {
    if (openId) {
      document
        .getElementById(`material-${openId}`)
        ?.scrollIntoView({ block: "start" });
    }
  }, [openId]);

  const libraryUrl = `/library${toQueryString(filters)}`;

  // 검색 조건을 주소에 반영해 새로고침·수정 후 돌아와도 같은 결과를 보여 준다.
  // 수정·삭제 후 붙은 ?notice=도 여기서 지워, 새로고침 때 안내가 다시 뜨지 않게 한다.
  useEffect(() => {
    const current = window.location.pathname + window.location.search;
    if (current !== libraryUrl) {
      window.history.replaceState(null, "", libraryUrl);
    }
  }, [libraryUrl, items]);

  const yearOptions = useMemo(() => {
    const years = new Set<string>();
    for (const item of items) {
      const year = materialYear(item);
      if (year) years.add(year);
    }
    return [...years].sort((a, b) => b.localeCompare(a));
  }, [items]);

  const results = useMemo(() => {
    return items
      .filter((item) => {
        if (filters.project && item.projectId !== filters.project) return false;
        if (filters.type && item.materialType !== filters.type) return false;
        if (filters.lang && item.language !== filters.lang) return false;
        if (filters.rel) {
          const rel = item.relevance === null ? "none" : String(item.relevance);
          if (rel !== filters.rel) return false;
        }
        if (filters.status && item.status !== filters.status) return false;
        if (filters.year && (materialYear(item) ?? "none") !== filters.year) {
          return false;
        }
        return materialMatchesSearch(item, filters.q);
      })
      .sort(compareItems(filters.sort));
  }, [items, filters]);

  function update(patch: Partial<Filters>) {
    setFilters((prev) => ({ ...prev, ...patch }));
  }

  function toggleDetail(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // 적용 중인 조건을 칩으로 보여 주고, 칩의 ×로 하나씩 해제한다.
  const activeChips: { key: Exclude<keyof Filters, "sort">; label: string }[] =
    [];
  if (filters.q) activeChips.push({ key: "q", label: `검색: ${filters.q}` });
  if (filters.project) {
    const name = projects.find((p) => p.id === filters.project)?.name;
    activeChips.push({ key: "project", label: `프로젝트: ${name}` });
  }
  if (filters.type) {
    activeChips.push({
      key: "type",
      label: `유형: ${MATERIAL_TYPE_LABEL[filters.type as keyof typeof MATERIAL_TYPE_LABEL]}`,
    });
  }
  if (filters.lang) {
    activeChips.push({
      key: "lang",
      label: `언어: ${MATERIAL_LANGUAGE_LABEL[filters.lang as keyof typeof MATERIAL_LANGUAGE_LABEL]}`,
    });
  }
  if (filters.rel) {
    activeChips.push({
      key: "rel",
      label: `관련도: ${filters.rel === "none" ? "미평가" : `${filters.rel}점`}`,
    });
  }
  if (filters.status) {
    activeChips.push({
      key: "status",
      label: `상태: ${MATERIAL_STATUS_LABEL[filters.status as keyof typeof MATERIAL_STATUS_LABEL]}`,
    });
  }
  if (filters.year) {
    activeChips.push({
      key: "year",
      label: `발행 연도: ${filters.year === "none" ? "연도 없음" : filters.year}`,
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-page-title">라이브러리</h1>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/library/drive"
              className="rounded-lg bg-navy-900 px-3 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800"
            >
              Google Drive에서 가져오기
            </Link>
            <Link
              href={`/library/import${filters.project ? `?project=${encodeURIComponent(filters.project)}` : ""}`}
              className="rounded-lg border border-navy-200 bg-white px-3 py-1.5 text-sm font-semibold text-navy-800 transition-colors hover:bg-navy-50"
            >
              CSV 일괄 등록
            </Link>
          </div>
        </div>
        <p className="text-sm text-slate-600">
          모든 프로젝트의 연구 자료를 한곳에서 찾고 관리합니다.
        </p>
        <p className="mt-2 text-sm text-slate-700">
          전체 자료{" "}
          <span className="text-lg font-bold text-navy-700">{items.length}</span>
          건 · 프로젝트 {projects.length}개
        </p>
      </div>

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="relative">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.8}
            stroke="currentColor"
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="m21 21-4.35-4.35M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z"
            />
          </svg>
          <input
            type="search"
            aria-label="자료 검색"
            value={filters.q}
            onChange={(e) => update({ q: e.target.value })}
            placeholder="제목·저자·키워드·태그·초록에서 검색"
            className="w-full rounded-xl border border-slate-300 py-3 pl-11 pr-4 text-base focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            프로젝트
            <select
              value={filters.project}
              onChange={(e) => update({ project: e.target.value })}
              className={SELECT_CLASS}
            >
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
            <select
              value={filters.type}
              onChange={(e) => update({ type: e.target.value })}
              className={SELECT_CLASS}
            >
              <option value="">전체</option>
              {Object.entries(MATERIAL_TYPE_LABEL).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            언어
            <select
              value={filters.lang}
              onChange={(e) => update({ lang: e.target.value })}
              className={SELECT_CLASS}
            >
              <option value="">전체</option>
              {Object.entries(MATERIAL_LANGUAGE_LABEL).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            연구 관련도
            <select
              value={filters.rel}
              onChange={(e) => update({ rel: e.target.value })}
              className={SELECT_CLASS}
            >
              <option value="">전체</option>
              {["5", "4", "3", "2", "1"].map((rel) => (
                <option key={rel} value={rel}>
                  {rel}점
                </option>
              ))}
              <option value="none">미평가</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            연구 상태
            <select
              value={filters.status}
              onChange={(e) => update({ status: e.target.value })}
              className={SELECT_CLASS}
            >
              <option value="">전체</option>
              {Object.entries(MATERIAL_STATUS_LABEL).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            발행 연도
            <select
              value={filters.year}
              onChange={(e) => update({ year: e.target.value })}
              className={SELECT_CLASS}
            >
              <option value="">전체</option>
              {yearOptions.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
              <option value="none">연도 없음</option>
            </select>
          </label>
        </div>

        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-xs font-medium text-slate-500">적용 중</span>
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => update({ [chip.key]: "" })}
                aria-label={`${chip.label} 조건 해제`}
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-navy-50 px-3 py-1 text-xs font-medium text-navy-800 hover:bg-navy-100"
              >
                <span className="truncate">{chip.label}</span>
                <span aria-hidden="true">×</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setFilters({ ...EMPTY_FILTERS, sort: filters.sort })}
              className="text-xs font-medium text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
            >
              모두 지우기
            </button>
          </div>
        )}
      </section>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600" aria-live="polite">
          {activeChips.length > 0 ? (
            <>
              검색 결과 <span className="font-semibold text-slate-900">{results.length}</span>건
              <span className="text-slate-400"> / 전체 {items.length}건</span>
            </>
          ) : (
            <>
              <span className="font-semibold text-slate-900">{results.length}</span>건 표시
            </>
          )}
        </p>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
          정렬
          <select
            value={filters.sort}
            onChange={(e) => update({ sort: e.target.value as SortKey })}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
          >
            {Object.entries(SORT_LABEL).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-slate-600">아직 등록된 연구 자료가 없습니다.</p>
          <p className="mt-1 text-sm text-slate-500">
            연구 프로젝트에 들어가 &lsquo;새 연구 자료 등록&rsquo;으로 첫 자료를 넣어 보세요.
          </p>
          <Link
            href="/projects"
            className="mt-4 inline-block rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600"
          >
            연구 프로젝트로 가기
          </Link>
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-slate-600">조건에 맞는 자료가 없습니다.</p>
          <p className="mt-1 text-sm text-slate-500">
            검색어를 바꾸거나 필터 조건을 풀어 보세요.
          </p>
          <button
            type="button"
            onClick={() => setFilters({ ...EMPTY_FILTERS, sort: filters.sort })}
            className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            검색·필터 모두 지우기
          </button>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {results.map((item) => {
            const isOpen = expanded.has(item.id);
            const keywords = splitList(item.keywords);
            const tags = splitList(item.tags);
            return (
              <li
                key={item.id}
                id={`material-${item.id}`}
                className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {item.materialType && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                        {MATERIAL_TYPE_LABEL[item.materialType]}
                      </span>
                    )}
                    {item.language && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-600">
                        {MATERIAL_LANGUAGE_LABEL[item.language]}
                      </span>
                    )}
                    <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-700">
                      {MATERIAL_STATUS_LABEL[item.status]}
                    </span>
                    <span className="rounded-md bg-navy-50 px-2 py-0.5 font-medium text-navy-800">
                      관련도 {item.relevance ?? "미평가"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => toggleDetail(item.id)}
                      aria-expanded={isOpen}
                      className={BUTTON_CLASS}
                    >
                      {isOpen ? "상세 닫기" : "상세 보기"}
                    </button>
                    <Link
                      href={`/analysis?material=${encodeURIComponent(item.id)}`}
                      className={BUTTON_CLASS}
                    >
                      AI 요약
                    </Link>
                    {item.projectName !== null && (
                      <>
                        <Link
                          href={`/projects/${item.projectId}/materials/${item.id}/edit?returnTo=${encodeURIComponent(libraryUrl)}`}
                          className={BUTTON_CLASS}
                        >
                          수정
                        </Link>
                        <ConfirmDeleteDialog
                          triggerLabel="삭제"
                          triggerClassName={DELETE_BUTTON_CLASS}
                          title="연구 자료를 삭제할까요?"
                          action={deleteMaterialAction.bind(
                            null,
                            item.projectId,
                            item.id
                          )}
                        >
                          <input type="hidden" name="returnTo" value={libraryUrl} />
                          <p>
                            「{item.title}」 자료를 삭제합니다. 삭제한 내용은{" "}
                            <code className="text-xs">data/trash</code> 폴더에 보관
                            파일로 남습니다.
                          </p>
                        </ConfirmDeleteDialog>
                      </>
                    )}
                  </div>
                </div>

                <h2 className="mt-2 font-semibold text-slate-900">{item.title}</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {[item.authors, item.year].filter(Boolean).join(" · ") ||
                    "저자/연도 정보 없음"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  프로젝트{" "}
                  {item.projectName !== null ? (
                    <Link
                      href={`/projects/${item.projectId}#material-${item.id}`}
                      className="font-medium text-navy-700 hover:underline"
                    >
                      {item.projectName}
                    </Link>
                  ) : (
                    <span className="text-slate-400">연결된 프로젝트 없음</span>
                  )}
                </p>

                {(keywords.length > 0 || tags.length > 0) && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {keywords.map((keyword) => (
                      <span
                        key={`k-${keyword}`}
                        className="rounded-full bg-navy-50 px-2.5 py-0.5 text-xs font-medium text-navy-800"
                      >
                        {keyword}
                      </span>
                    ))}
                    {tags.map((tag) => (
                      <span
                        key={`t-${tag}`}
                        className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}

                {isOpen && (
                  <dl className="mt-4 grid gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-[8rem_1fr]">
                    <DetailRow label="출처" value={item.source} />
                    {biblioSummary(item) && <DetailRow label="서지정보" value={biblioSummary(item)} />}
                    {item.doi && (
                      <DetailRow label="DOI">
                        <a
                          href={doiUrl(item.doi)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="break-all text-navy-700 hover:underline"
                        >
                          {item.doi}
                        </a>
                      </DetailRow>
                    )}
                    <DetailRow label="URL">
                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="break-all text-navy-700 hover:underline"
                        >
                          {item.url}
                        </a>
                      )}
                    </DetailRow>
                    <DetailRow label="논문 활용 장·절" value={item.chapterSection} />
                    <DetailRow label="초록" value={item.abstract} />
                    <DetailRow label="나의 관점" value={item.memo} />
                    <DetailRow label="본문 발췌" value={item.excerpt} />
                    <DetailRow
                      label="등록일"
                      value={`${formatDate(item.createdAt)}${
                        item.updatedAt ? ` · 수정 ${formatDate(item.updatedAt)}` : ""
                      }`}
                    />
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function DetailRow({
  label,
  value,
  children,
}: {
  label: string;
  value?: string;
  children?: ReactNode;
}) {
  const content = children ?? value;
  return (
    <>
      <dt className="text-xs font-medium text-slate-500 sm:pt-0.5">{label}</dt>
      <dd className="-mt-2 whitespace-pre-wrap leading-relaxed text-slate-700 sm:mt-0">
        {content || <span className="text-slate-400">없음</span>}
      </dd>
    </>
  );
}
