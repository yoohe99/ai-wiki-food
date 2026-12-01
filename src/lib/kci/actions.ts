"use server";

import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getActionDenial } from "@/lib/auth/dal";

import { revalidatePath } from "next/cache";
import {
  KCI_REGISTER_MAX,
  kciArticlesToCsv,
  validateKciQuery,
  type KciArticle,
  type KciSearchQuery,
} from "@/lib/kci/articleSearch";
import { searchKciArticles } from "@/lib/kci/client";
import { analyzeImportCsv, IMPORT_MAX_BYTES } from "@/lib/materialImport/importer";
import { getStore } from "@/lib/storage";
import { storeErrorMessage } from "@/lib/storage/supabaseStore";

// KCI 검색·Library 등록 서버 액션. KCI 호출과 인증키는 서버에만 있다(브라우저에는 결과만 보낸다).
// 등록은 CSV 일괄 등록(10-2)과 같은 검증·중복 검사(analyzeImportCsv)와 저장(createMaterials)을 쓴다.

/** 검색 결과 한 건 + Library 기준 등록 가능 여부 */
export interface KciResultItem extends KciArticle {
  status: "ok" | "duplicate" | "error";
  reasons: string[];
}

export type KciSearchState =
  | { status: "error"; message: string; notConfigured?: boolean }
  | { status: "done"; query: KciSearchQuery; total: number; items: KciResultItem[] };

/** 검색 결과마다 지금 Library 기준으로 등록 가능·중복·등록 불가를 표시한다(저장하지 않음). */
async function markDuplicates(articles: KciArticle[]): Promise<KciResultItem[]> {
  if (articles.length === 0) return [];
  const analysis = analyzeImportCsv(kciArticlesToCsv(articles), await getStore().listAllMaterials());
  if (!analysis.ok) {
    return articles.map((a) => ({ ...a, status: "error", reasons: [analysis.message] }));
  }
  // CSV 줄 번호 = 순서 + 2(머리글 1줄). 빈 행은 없으므로 순서가 그대로 맞는다.
  const byLine = new Map(analysis.rows.map((r) => [r.line, r]));
  return articles.map((a, i) => {
    const row = byLine.get(i + 2);
    return {
      ...a,
      status: row?.status ?? "error",
      reasons: (row?.reasons ?? ["등록할 수 없는 항목입니다."]).map((r) =>
        r.replace(/이 CSV의 (\d+)번째 줄/g, (_, n) => `이 검색 결과의 ${Number(n) - 1}번째 논문`)
      ),
    };
  });
}

export async function searchKciAction(raw: Partial<Record<keyof KciSearchQuery, unknown>>): Promise<KciSearchState> {
  // KCI 검색은 외부 API를 호출하므로 관리자만(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied };
  const checked = validateKciQuery(raw ?? {});
  if (!checked.ok) return { status: "error", message: checked.message };
  const result = await searchKciArticles(checked.query);
  if (!result.ok) {
    return { status: "error", message: result.message, notConfigured: result.error === "not-configured" };
  }
  return {
    status: "done",
    query: checked.query,
    total: result.total,
    items: await markDuplicates(result.articles),
  };
}

export type KciRegisterState =
  | { status: "error"; message: string }
  | {
      status: "done";
      projectId: string; // "" = 프로젝트 미지정
      projectName: string | null;
      created: { articleId: string; materialId: string; title: string }[];
      skipped: { articleId: string; title: string; reasons: string[] }[];
    };

// 등록 요청을 한 번에 하나씩 처리한다(검사와 저장 사이에 다른 등록이 끼어들어 중복이 생기지 않게).
let registerQueue: Promise<unknown> = Promise.resolve();

function cleanArticle(value: unknown): KciArticle | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const s = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  return {
    articleId: s("articleId"),
    title: s("title"),
    titleEnglish: s("titleEnglish"),
    authors: s("authors"),
    authorsRaw: Array.isArray(v.authorsRaw) ? v.authorsRaw.filter((x): x is string => typeof x === "string") : [],
    year: s("year"),
    month: s("month"),
    journalName: s("journalName"),
    publisher: s("publisher"),
    volume: s("volume"),
    issue: s("issue"),
    pages: s("pages"),
    abstract: s("abstract"),
    doi: s("doi"),
    doiRaw: s("doiRaw"),
    url: s("url"),
    uci: s("uci"),
  };
}

/**
 * 선택한 KCI 논문을 Library에 등록한다. 기존 자료는 절대 고치지 않고, 등록 직전에 다시 중복 검사를 해
 * 등록 가능한 것만 새로 추가한다. projectId가 ""이면 프로젝트 미지정 자료로 등록한다.
 */
export async function registerKciArticlesAction(projectIdRaw: unknown, articlesRaw: unknown): Promise<KciRegisterState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied };
  const run = async (): Promise<KciRegisterState> => {
    const projectId = typeof projectIdRaw === "string" ? projectIdRaw.trim() : "";
    const articles = (Array.isArray(articlesRaw) ? articlesRaw : []).map(cleanArticle).filter((a): a is KciArticle => !!a);
    if (articles.length === 0) return { status: "error", message: "등록할 논문을 1건 이상 선택하세요." };
    if (articles.length > KCI_REGISTER_MAX) {
      return { status: "error", message: `한 번에 최대 ${KCI_REGISTER_MAX}건까지 등록할 수 있습니다.` };
    }
    const store = getStore();
    let projectName: string | null = null;
    if (projectId) {
      const project = await store.getProject(projectId);
      if (!project) return { status: "error", message: "선택한 프로젝트를 찾을 수 없습니다. 화면을 새로고침하세요." };
      projectName = project.name;
    }
    const csv = kciArticlesToCsv(articles);
    if (new TextEncoder().encode(csv).length > IMPORT_MAX_BYTES) {
      return { status: "error", message: "선택한 논문의 내용이 너무 많습니다. 나눠서 등록하세요." };
    }
    const analysis = analyzeImportCsv(csv, await store.listAllMaterials());
    if (!analysis.ok) return { status: "error", message: analysis.message };

    const okRows = analysis.rows.filter((r) => r.status === "ok" && r.input);
    let saved: Awaited<ReturnType<typeof store.createMaterials>> = [];
    try {
      saved = okRows.length > 0 ? await store.createMaterials(projectId, okRows.map((r) => r.input!)) : [];
    } catch (err) {
      const message = storeErrorMessage(err);
      if (message) return { status: "error" as const, message: `등록 중 오류가 나서 한 건도 저장하지 않았습니다: ${message}` };
      throw err;
    }
    const created = okRows.map((r, i) => ({
      articleId: articles[r.line - 2].articleId,
      materialId: saved[i].id,
      title: r.title,
    }));
    const skipped = analysis.rows
      .filter((r) => r.status !== "ok")
      .map((r) => ({
        articleId: articles[r.line - 2].articleId,
        title: r.title || "(제목 없음)",
        reasons: r.reasons.map((x) => x.replace(/이 CSV의 (\d+)번째 줄/g, (_, n) => `선택한 ${Number(n) - 1}번째 논문`)),
      }));

    if (created.length > 0) {
      revalidatePath("/library");
      if (projectId) revalidatePath(`/projects/${projectId}`);
    }
    return { status: "done", projectId, projectName, created, skipped };
  };
  const next = registerQueue.then(run, run);
  registerQueue = next.catch(() => undefined);
  return next;
}
