"use client";

import Link from "next/link";
import { useRef, useState, useTransition, type FormEvent } from "react";
import {
  EMPTY_KCI_QUERY,
  KCI_DISPLAY_COUNTS,
  KCI_REGISTER_MAX,
  KCI_SORTS,
  type KciSearchQuery,
} from "@/lib/kci/articleSearch";
import {
  registerKciArticlesAction,
  searchKciAction,
  type KciRegisterState,
  type KciResultItem,
  type KciSearchState,
} from "@/lib/kci/actions";
import { doiUrl } from "@/lib/materials";

// KCI 논문 검색 화면. 검색과 등록은 서버 액션이 하고(인증키는 서버에만 있음), 이 화면은 결과만 받는다.

const INPUT =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100";
const LABEL = "text-xs font-medium text-slate-600";

type TextField = "title" | "author" | "journal" | "institution" | "keyword" | "yearFrom" | "yearTo";

const FIELDS: { name: TextField; label: string; placeholder: string; required?: boolean; inputMode?: "numeric" }[] = [
  { name: "title", label: "논문 제목", placeholder: "예) 김치", required: true },
  { name: "author", label: "저자", placeholder: "예) 홍길동" },
  { name: "journal", label: "학술지명", placeholder: "예) 한국식생활문화학회지" },
  { name: "institution", label: "발행기관", placeholder: "예) 한국식생활문화학회" },
  { name: "keyword", label: "키워드", placeholder: "예) 발효" },
  { name: "yearFrom", label: "발행 연도(부터)", placeholder: "예) 2020", inputMode: "numeric" },
  { name: "yearTo", label: "발행 연도(까지)", placeholder: "예) 2024", inputMode: "numeric" },
];

function Abstract({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return <p className="text-xs text-slate-400">KCI 응답에 초록이 없습니다.</p>;
  const long = Array.from(text).length > 180;
  return (
    <div className="text-xs leading-relaxed text-slate-600">
      <p className={`whitespace-pre-wrap break-words ${open || !long ? "" : "line-clamp-3"}`}>{text}</p>
      {long && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="mt-0.5 font-medium text-navy-700 hover:underline">
          {open ? "초록 접기" : "초록 더 보기"}
        </button>
      )}
    </div>
  );
}

export default function KciSearch({
  projects,
  configured,
  initialProjectId,
  readOnlyDemo = false,
}: {
  projects: { id: string; name: string }[];
  configured: boolean;
  initialProjectId: string;
  /** 읽기 전용 시연판이면 KCI 미연결 대신 시연판 안내를 보여 준다. */
  readOnlyDemo?: boolean;
}) {
  const [form, setForm] = useState<KciSearchQuery>(EMPTY_KCI_QUERY);
  const [search, setSearch] = useState<KciSearchState | null>(null);
  const [selected, setSelected] = useState<Map<string, KciResultItem>>(new Map());
  const [registered, setRegistered] = useState<Set<string>>(new Set());
  const [projectId, setProjectId] = useState(initialProjectId);
  const [register, setRegister] = useState<KciRegisterState | null>(null);
  const [searching, startSearch] = useTransition();
  const [registering, startRegister] = useTransition();
  const lock = useRef(false);

  function runSearch(query: KciSearchQuery) {
    if (lock.current) return;
    lock.current = true;
    startSearch(async () => {
      try {
        setSearch(await searchKciAction(query));
      } catch {
        setSearch({ status: "error", message: "검색 요청 중 오류가 발생했습니다. 잠시 후 다시 시도하세요." });
      } finally {
        lock.current = false;
      }
    });
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const query = { ...form, page: 1 };
    setForm(query);
    setRegister(null);
    runSearch(query);
  }

  function goPage(page: number) {
    if (search?.status !== "done") return;
    const query = { ...search.query, page };
    setForm(query);
    runSearch(query);
  }

  function toggle(item: KciResultItem) {
    setSelected((cur) => {
      const next = new Map(cur);
      if (next.has(item.articleId)) next.delete(item.articleId);
      else if (next.size < KCI_REGISTER_MAX) next.set(item.articleId, item);
      return next;
    });
  }

  function onRegister() {
    if (lock.current || selected.size === 0) return;
    lock.current = true;
    const articles = [...selected.values()];
    startRegister(async () => {
      try {
        const result = await registerKciArticlesAction(projectId, articles);
        setRegister(result);
        if (result.status === "done") {
          setRegistered((cur) => new Set([...cur, ...result.created.map((c) => c.articleId)]));
          setSelected(new Map());
        }
      } catch {
        setRegister({ status: "error", message: "등록 요청 중 오류가 발생했습니다. 잠시 후 다시 시도하세요." });
      } finally {
        lock.current = false;
      }
    });
  }

  const done = search?.status === "done" ? search : null;
  const firstIndex = done ? (done.query.page - 1) * done.query.displayCount + 1 : 0;
  const lastPage = done ? Math.max(1, Math.ceil(done.total / done.query.displayCount)) : 1;

  return (
    <div className="flex flex-col gap-5">
      {!configured && (
        <div className="rounded-lg border border-navy-200 bg-navy-50 px-4 py-3 text-sm text-navy-900">
          {readOnlyDemo ? (
            "읽기 전용 시연판에서는 KCI 검색과 Library 등록을 하지 않습니다. 검색 화면 구성만 확인할 수 있습니다."
          ) : (
            <>
              현재 KCI 검색 기능은 연결되어 있지 않습니다. 서버에 <code>KCI_API_KEY</code> 환경변수를 설정하면 검색할 수
              있습니다.
            </>
          )}
        </div>
      )}

      <form onSubmit={onSubmit} className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          {FIELDS.map((f) => (
            <div key={f.name} className={`flex flex-col gap-1 ${f.name === "title" ? "sm:col-span-2" : ""}`}>
              <label htmlFor={`kci-${f.name}`} className={LABEL}>
                {f.label} {f.required && <span className="text-rose-500">*</span>}
              </label>
              <input
                id={`kci-${f.name}`}
                name={f.name}
                value={form[f.name]}
                onChange={(e) => setForm((cur) => ({ ...cur, [f.name]: e.target.value }))}
                required={f.required}
                inputMode={f.inputMode}
                maxLength={f.inputMode ? 4 : 200}
                placeholder={f.placeholder}
                className={INPUT}
              />
            </div>
          ))}
          <div className="flex flex-col gap-1">
            <label htmlFor="kci-sort" className={LABEL}>
              정렬
            </label>
            <select
              id="kci-sort"
              value={form.sort}
              onChange={(e) => setForm((cur) => ({ ...cur, sort: e.target.value as KciSearchQuery["sort"] }))}
              className={INPUT}
            >
              {Object.entries(KCI_SORTS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="kci-count" className={LABEL}>
              한 번에 볼 건수
            </label>
            <select
              id="kci-count"
              value={form.displayCount}
              onChange={(e) => setForm((cur) => ({ ...cur, displayCount: Number(e.target.value) }))}
              className={INPUT}
            >
              {KCI_DISPLAY_COUNTS.map((n) => (
                <option key={n} value={n}>
                  {n}건
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-xs text-slate-500">
          KCI 논문 검색 API는 <b>논문 제목이 필수</b> 검색 조건입니다. 저자·학술지명·발행기관·키워드·발행 연도는 제목과 함께
          쓰는 추가 조건입니다.
        </p>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={searching || !configured}
            className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {searching ? "검색하는 중..." : "KCI에서 검색"}
          </button>
        </div>
      </form>

      {search?.status === "error" && (
        <div
          role="alert"
          className={`rounded-lg border px-4 py-3 text-sm ${
            search.notConfigured ? "border-amber-200 bg-amber-50 text-amber-800" : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {search.message}
        </div>
      )}

      {done && (
        <section aria-label="검색 결과" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-800">
              검색 결과 {done.total.toLocaleString("ko-KR")}건
              {done.items.length > 0 && (
                <span className="ml-1 font-normal text-slate-500">
                  ({firstIndex}–{firstIndex + done.items.length - 1}번째)
                </span>
              )}
            </h2>
            {lastPage > 1 && (
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={searching || done.query.page <= 1}
                  onClick={() => goPage(done.query.page - 1)}
                  className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
                >
                  이전
                </button>
                <span className="text-slate-500">
                  {done.query.page} / {lastPage}
                </span>
                <button
                  type="button"
                  disabled={searching || done.query.page >= lastPage}
                  onClick={() => goPage(done.query.page + 1)}
                  className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
                >
                  다음
                </button>
              </div>
            )}
          </div>

          {done.items.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
              검색 결과가 없습니다. 제목 검색어를 줄이거나 다른 조건을 빼고 다시 검색해 보세요.
            </p>
          ) : (
            <>
              <p className="text-xs text-slate-500">
                KCI 검색 결과에는 키워드가 제공되지 않아, 등록한 자료의 키워드는 비어 있습니다. 표시된 서지정보는 KCI 응답 그대로이며
                앱이 채우거나 고치지 않습니다.
              </p>
              <ul className="flex flex-col gap-2">
                {done.items.map((item) => {
                  const isRegistered = registered.has(item.articleId);
                  const selectable = item.status === "ok" && !isRegistered;
                  const checked = selected.has(item.articleId);
                  const biblio = [
                    item.journalName,
                    item.volume ? (item.issue ? `${item.volume}(${item.issue})` : item.volume) : item.issue ? `(${item.issue})` : "",
                    item.pages && `${item.pages}쪽`,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <li
                      key={`${item.articleId}-${item.title}`}
                      className={`rounded-xl border bg-white p-4 ${checked ? "border-navy-300 ring-1 ring-navy-200" : "border-slate-200"}`}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          aria-label={`${item.title} 선택`}
                          checked={checked}
                          disabled={!selectable || (!checked && selected.size >= KCI_REGISTER_MAX)}
                          onChange={() => toggle(item)}
                          className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-navy-700 disabled:opacity-40"
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <p className="break-words font-semibold text-slate-900">{item.title || "(제목 없음)"}</p>
                          {item.titleEnglish && <p className="break-words text-xs text-slate-500">{item.titleEnglish}</p>}
                          <p className="break-words text-sm text-slate-600">
                            {[item.authors || "저자 정보 없음", item.year || "연도 정보 없음"].join(" · ")}
                          </p>
                          {biblio && <p className="break-words text-xs text-slate-600">{biblio}</p>}
                          {item.publisher && <p className="break-words text-xs text-slate-500">발행기관 {item.publisher}</p>}
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                            {item.doi ? (
                              <a href={doiUrl(item.doi)} target="_blank" rel="noreferrer" className="break-all text-navy-700 hover:underline">
                                DOI {item.doi}
                              </a>
                            ) : item.doiRaw ? (
                              <span className="text-amber-700">DOI 형식이 아닌 값({item.doiRaw})이라 저장하지 않습니다</span>
                            ) : (
                              <span className="text-slate-400">DOI 없음</span>
                            )}
                            {item.url ? (
                              <a href={item.url} target="_blank" rel="noreferrer" className="text-navy-700 hover:underline">
                                KCI 원문 페이지
                              </a>
                            ) : (
                              <span className="text-slate-400">원문 URL 없음</span>
                            )}
                          </div>
                          <Abstract text={item.abstract} />
                          {isRegistered ? (
                            <p className="text-xs font-medium text-emerald-700">Library에 등록했습니다.</p>
                          ) : item.status === "duplicate" ? (
                            <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
                              이미 등록된 자료 — {item.reasons.join(" ")}
                            </p>
                          ) : item.status === "error" ? (
                            <p className="rounded bg-rose-50 px-2 py-1 text-xs text-rose-700">등록할 수 없음 — {item.reasons.join(" ")}</p>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      )}

      {(selected.size > 0 || register) && (
        <section
          aria-label="Library 등록"
          className="sticky bottom-3 flex flex-col gap-3 rounded-xl border border-navy-200 bg-white/95 p-4 shadow-lg backdrop-blur"
        >
          {selected.size > 0 && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex flex-1 flex-col gap-1">
                <label htmlFor="kci-project" className={LABEL}>
                  등록할 프로젝트
                </label>
                <select id="kci-project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className={INPUT}>
                  <option value="">프로젝트 미지정</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={onRegister}
                disabled={registering}
                className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {registering ? "등록하는 중..." : `선택한 ${selected.size}건 Library에 등록`}
              </button>
            </div>
          )}
          {selected.size > 0 && !projectId && (
            <p className="text-xs text-slate-500">
              프로젝트 미지정 자료는 Library에서 볼 수 있지만, 지금은 프로젝트에 속한 자료만 화면에서 수정·삭제할 수 있습니다.
            </p>
          )}
          {register?.status === "error" && <p className="text-sm text-rose-700">{register.message}</p>}
          {register?.status === "done" && (
            <div className="flex flex-col gap-1 text-sm">
              <p className="text-emerald-700">
                {register.created.length}건을 {register.projectName ? `「${register.projectName}」 프로젝트` : "프로젝트 미지정 자료"}로
                등록했습니다.
                {register.skipped.length > 0 && ` ${register.skipped.length}건은 등록하지 않았습니다.`}
              </p>
              {register.skipped.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-amber-800">
                  {register.skipped.map((s) => (
                    <li key={s.articleId || s.title} className="break-words">
                      {s.title}: {s.reasons.join(" ")}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-3 text-xs">
                <Link href="/library" className="font-medium text-navy-700 hover:underline">
                  Library에서 보기 →
                </Link>
                {register.projectId && (
                  <Link href={`/projects/${register.projectId}`} className="font-medium text-navy-700 hover:underline">
                    프로젝트에서 보기 →
                  </Link>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
