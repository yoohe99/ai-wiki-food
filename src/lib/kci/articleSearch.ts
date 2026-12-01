import { toCsvCell } from "@/lib/materialImport/csv";
import { IMPORT_COLUMNS, type ImportColumn } from "@/lib/materialImport/importer";
import { normalizeDoi } from "@/lib/materials";
import { childrenNamed, findAll, parseXml, textContent, type XmlElement } from "@/lib/kci/xml";

// KCI Open API '논문 기본 정보 제공'(apiCode=articleSearch) — 요청 만들기와 XML 응답 해석(순수 함수).
// 근거: KCI 포털 OPEN API 명세(openDataView.kci?datasetBean.dtstSeqNo=1, 최종수정 2024-04-05)에 적힌 항목만 쓴다.
//  - 요청: key·apiCode·title(필수), author, journal, institution(발행기관), keyword, dateFrom/dateTo(YYYYMM),
//          page, displayCount(기본 10, 최대 100), sortNm(title/author/pubiYr, 기본은 정확도)
//  - 응답: result/total, outputData/record → journalInfo(journal-name, publisher-name, pub-year, pub-mon, volume, issue),
//          articleInfo[article-id](title-group/article-title[lang], author-group/author, abstract-group/abstract[lang],
//          fpage, lpage, doi, uci, url …)
//  - 응답 명세에 키워드 항목은 없다 → 키워드는 가져오지 않는다(빈 값).
//  - 오류: 명세의 '에러 메시지' 문구로 판별한다(오류 XML의 구조는 명세에 없음).

export const KCI_ENDPOINT = "https://open.kci.go.kr/po/openapi/openApiSearch.kci";
export const KCI_API_CODE = "articleSearch";
/** 명세 표에서 title은 필수(O)다. 실제 호출로 다르게 확인되면 이 값만 바꾼다. */
export const KCI_TITLE_REQUIRED = true;
export const KCI_DISPLAY_COUNTS = [10, 20, 50, 100] as const;
export const KCI_MAX_PAGE = 1000;
/** 한 번에 Library에 등록할 수 있는 최대 건수(명세의 최대 출력 건수와 같다). */
export const KCI_REGISTER_MAX = 100;

export const KCI_SORTS = {
  "": "정확도(기본)",
  title: "제목",
  author: "저자명",
  pubiYr: "발행일자",
} as const;
export type KciSort = keyof typeof KCI_SORTS;

/** 명세의 에러 메시지(문구 일부로 찾는다). */
export const KCI_ERROR_MESSAGES = [
  "필수 요청 파라미터가 없음",
  "등록되지 않은 key",
  "사용기간이 종료",
  "파라미터 범위 오류",
  "등록되지 않은 서비스",
  "검색 조건이 없습니다",
  "범위가 맞지 않습니다",
  "자리 숫자만 가능합니다",
] as const;

export interface KciSearchQuery {
  title: string;
  author: string;
  journal: string;
  institution: string;
  keyword: string;
  yearFrom: string; // YYYY
  yearTo: string; // YYYY
  page: number;
  displayCount: number;
  sort: KciSort;
}

export const EMPTY_KCI_QUERY: KciSearchQuery = {
  title: "",
  author: "",
  journal: "",
  institution: "",
  keyword: "",
  yearFrom: "",
  yearTo: "",
  page: 1,
  displayCount: 10,
  sort: "",
};

const TEXT_MAX = 200;

/** 화면·서버 공용 입력 확인. 문제가 없으면 정리된 값, 있으면 안내 문구. */
export function validateKciQuery(
  raw: Partial<Record<keyof KciSearchQuery, unknown>>,
  now: Date = new Date()
): { ok: true; query: KciSearchQuery } | { ok: false; message: string } {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const query: KciSearchQuery = {
    title: str(raw.title),
    author: str(raw.author),
    journal: str(raw.journal),
    institution: str(raw.institution),
    keyword: str(raw.keyword),
    yearFrom: str(raw.yearFrom),
    yearTo: str(raw.yearTo),
    page: Number(raw.page) || 1,
    displayCount: Number(raw.displayCount) || 10,
    sort: (str(raw.sort) in KCI_SORTS ? str(raw.sort) : "") as KciSort,
  };
  if (KCI_TITLE_REQUIRED && !query.title) {
    return { ok: false, message: "논문 제목(검색어)을 입력하세요. KCI 논문 검색 API는 제목이 필수 검색 조건입니다." };
  }
  for (const [label, value] of [
    ["논문 제목", query.title],
    ["저자", query.author],
    ["학술지명", query.journal],
    ["발행기관", query.institution],
    ["키워드", query.keyword],
  ] as const) {
    if (Array.from(value).length > TEXT_MAX) return { ok: false, message: `${label}은(는) ${TEXT_MAX}자 이하로 입력하세요.` };
  }
  const maxYear = now.getFullYear() + 1;
  for (const [label, value] of [["시작 연도", query.yearFrom], ["끝 연도", query.yearTo]] as const) {
    if (value && (!/^\d{4}$/.test(value) || Number(value) < 1900 || Number(value) > maxYear)) {
      return { ok: false, message: `${label}는 1900~${maxYear} 사이의 네 자리 연도로 입력하세요.` };
    }
  }
  if (query.yearFrom && query.yearTo && Number(query.yearFrom) > Number(query.yearTo)) {
    return { ok: false, message: "시작 연도가 끝 연도보다 늦습니다." };
  }
  if (!Number.isInteger(query.page) || query.page < 1 || query.page > KCI_MAX_PAGE) {
    return { ok: false, message: "페이지 번호가 올바르지 않습니다." };
  }
  if (!(KCI_DISPLAY_COUNTS as readonly number[]).includes(query.displayCount)) {
    return { ok: false, message: "출력 건수는 10, 20, 50, 100 중에서 고르세요." };
  }
  return { ok: true, query };
}

/** 요청 파라미터(인증키 제외). 인증키는 서버의 호출 함수에서만 붙인다. */
export function buildKciSearchParams(query: KciSearchQuery): URLSearchParams {
  const params = new URLSearchParams();
  params.set("apiCode", KCI_API_CODE);
  params.set("title", query.title);
  if (query.author) params.set("author", query.author);
  if (query.journal) params.set("journal", query.journal);
  if (query.institution) params.set("institution", query.institution);
  if (query.keyword) params.set("keyword", query.keyword);
  // 발행 연도: 명세의 dateFrom/dateTo(발행년월 6자리, YYYYMM)를 쓴다.
  if (query.yearFrom) params.set("dateFrom", `${query.yearFrom}01`);
  if (query.yearTo) params.set("dateTo", `${query.yearTo}12`);
  params.set("page", String(query.page));
  params.set("displayCount", String(query.displayCount));
  if (query.sort) params.set("sortNm", query.sort);
  return params;
}

// ── 응답 해석 ─────────────────────────────────────────────────

/** 검색 결과 한 건. KCI 응답에 있는 값만 담고, 없으면 빈 값이다. */
export interface KciArticle {
  articleId: string; // 논문 제어 번호(articleInfo의 article-id)
  title: string;
  titleEnglish: string;
  authors: string; // 저자명만(소속기관 괄호 제외), 쉼표로 구분
  authorsRaw: string[]; // 응답의 author 원문(저자명(소속기관))
  year: string; // pub-year
  month: string; // pub-mon
  journalName: string;
  publisher: string; // publisher-name(학술지 발행기관)
  volume: string;
  issue: string;
  pages: string; // fpage-lpage
  abstract: string;
  doi: string; // 정규화된 DOI. 형식이 아니면 ""
  doiRaw: string; // 응답에 있던 DOI 원문(형식 확인용)
  url: string; // http(s) 주소만
  uci: string;
}

export type KciParseResult =
  | { ok: true; total: number; articles: KciArticle[] }
  | { ok: false; kind: "api-error" | "parse-error"; message: string };

function child(e: XmlElement | undefined, name: string): XmlElement | undefined {
  return e ? childrenNamed(e, name)[0] ?? findAll(e, name)[0] : undefined;
}

/** lang 속성이 원하는 값인 요소를 고르고, 없으면 첫 요소. */
function pickLang(list: XmlElement[], preferred: string[]): XmlElement | undefined {
  for (const lang of preferred) {
    const found = list.find((e) => (e.attrs.lang ?? "").toLowerCase() === lang && textContent(e));
    if (found) return found;
  }
  return list.find((e) => textContent(e));
}

/** "홍길동(테스트대학교)" → "홍길동". 명세상 author는 '저자명(소속기관)' 형식이다. */
export function authorName(raw: string): string {
  const t = raw.trim();
  const m = /^(.*?)\s*[(（][^()（）]*[)）]\s*$/.exec(t);
  return (m && m[1].trim()) || t;
}

function findApiError(text: string): string | null {
  const hit = KCI_ERROR_MESSAGES.find((msg) => text.includes(msg));
  if (!hit) return null;
  // 응답에서 그 문구가 들어 있는 줄을 그대로 보여 준다(태그 제거, 길이 제한).
  const line = text
    .replace(/<[^>]+>/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.includes(hit));
  return Array.from(line ?? hit).slice(0, 200).join("");
}

function articleFromRecord(record: XmlElement): KciArticle {
  const journal = child(record, "journalInfo");
  const article = child(record, "articleInfo");
  const titles = article ? findAll(article, "article-title") : [];
  const abstracts = article ? findAll(article, "abstract") : [];
  const authorsRaw = (article ? findAll(article, "author") : []).map(textContent).filter(Boolean);
  const fpage = textContent(child(article, "fpage"));
  const lpage = textContent(child(article, "lpage"));
  const doiRaw = textContent(child(article, "doi"));
  const url = textContent(child(article, "url"));
  return {
    articleId: article?.attrs["article-id"] ?? "",
    title: textContent(pickLang(titles, ["original"])),
    titleEnglish: textContent(titles.find((t) => (t.attrs.lang ?? "").toLowerCase() === "english")),
    authors: authorsRaw.map(authorName).filter(Boolean).join(", "),
    authorsRaw,
    year: textContent(child(journal, "pub-year")),
    month: textContent(child(journal, "pub-mon")),
    journalName: textContent(child(journal, "journal-name")),
    publisher: textContent(child(journal, "publisher-name")),
    volume: textContent(child(journal, "volume")),
    issue: textContent(child(journal, "issue")),
    pages: fpage && lpage && fpage !== lpage ? `${fpage}-${lpage}` : fpage || lpage,
    abstract: textContent(pickLang(abstracts, ["original", "english"])),
    doi: doiRaw ? normalizeDoi(doiRaw) ?? "" : "",
    doiRaw,
    url: /^https?:\/\/\S+$/i.test(url) ? url : "",
    uci: textContent(child(article, "uci")),
  };
}

/** KCI articleSearch 응답 XML을 해석한다. 예외를 던지지 않는다. */
export function parseKciArticleXml(xml: string): KciParseResult {
  if (!xml.trim()) return { ok: false, kind: "parse-error", message: "KCI 응답이 비어 있습니다." };
  const parsed = parseXml(xml);
  if (!parsed.ok) {
    const apiError = findApiError(xml);
    return apiError
      ? { ok: false, kind: "api-error", message: apiError }
      : { ok: false, kind: "parse-error", message: `KCI 응답을 해석하지 못했습니다(XML 형식 오류: ${parsed.message}).` };
  }
  const root = parsed.root;
  const totalEl = findAll(root, "total")[0];
  const records = findAll(root, "record");
  if (!totalEl && records.length === 0) {
    const apiError = findApiError(textContent(root));
    return apiError
      ? { ok: false, kind: "api-error", message: apiError }
      : { ok: false, kind: "parse-error", message: "KCI 응답에서 검색 결과(total·record)를 찾지 못했습니다." };
  }
  const articles = records.map(articleFromRecord).filter((a) => a.title || a.articleId);
  const totalText = textContent(totalEl);
  const total = /^\d+$/.test(totalText) ? Number(totalText) : articles.length;
  return { ok: true, total, articles };
}

// ── Library 등록용 변환 ──────────────────────────────────────

export const KCI_SOURCE_LABEL = "KCI";

/** KCI 논문 한 건을 CSV 일괄 등록(10-2)의 열 값으로 바꾼다. KCI에 없는 값은 비워 둔다. */
export function kciArticleToImportCells(article: KciArticle): Partial<Record<ImportColumn, string>> {
  return {
    title: article.title,
    authors: article.authors,
    year: article.year,
    materialType: "journal-article", // KCI 논문 검색 결과는 학술지 논문이다
    language: "", // 응답에 논문 언어 항목이 없어 비워 둔다
    source: KCI_SOURCE_LABEL,
    url: article.url,
    doi: article.doi,
    keywords: "", // 응답 명세에 키워드 항목이 없다
    abstract: article.abstract,
    journalName: article.journalName,
    volume: article.volume,
    issue: article.issue,
    pages: article.pages,
    publisher: "", // publisher-name은 학술지 발행기관(학회)이라 단행본 출판사 칸에 넣지 않는다
  };
}

/** 여러 건을 CSV 글로 만든다. 그대로 analyzeImportCsv에 넣어 같은 검증·중복 검사를 거친다. 줄 번호 = 순서 + 2 */
export function kciArticlesToCsv(articles: KciArticle[]): string {
  const header = IMPORT_COLUMNS.join(",");
  const rows = articles.map((a) => {
    const cells = kciArticleToImportCells(a);
    return IMPORT_COLUMNS.map((c) => toCsvCell(cells[c] ?? "")).join(",");
  });
  return [header, ...rows].join("\r\n");
}
