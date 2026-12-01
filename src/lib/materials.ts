import type {
  MaterialLanguage,
  MaterialRelevance,
  MaterialStatus,
  MaterialType,
  ResearchMaterial,
} from "@/lib/types";

// 연구 자료 분류 값과 한국어 라벨. 객체 키 순서가 곧 선택지 표시 순서다.
export const MATERIAL_TYPE_LABEL: Record<MaterialType, string> = {
  "journal-article": "학술논문",
  thesis: "학위논문",
  news: "뉴스 기사",
  book: "도서",
  report: "보고서",
  web: "웹페이지",
  video: "영상",
  other: "기타",
};

export const MATERIAL_LANGUAGE_LABEL: Record<MaterialLanguage, string> = {
  ko: "한국어",
  zh: "중국어",
  en: "영어",
  other: "기타",
};

export const MATERIAL_STATUS_LABEL: Record<MaterialStatus, string> = {
  collected: "수집",
  reviewing: "검토 중",
  planned: "활용 예정",
  cited: "인용 완료",
};

export const DEFAULT_MATERIAL_STATUS: MaterialStatus = "collected";

export function parseMaterialType(value: unknown): MaterialType | null {
  return typeof value === "string" && value in MATERIAL_TYPE_LABEL
    ? (value as MaterialType)
    : null;
}

export function parseMaterialLanguage(value: unknown): MaterialLanguage | null {
  return typeof value === "string" && value in MATERIAL_LANGUAGE_LABEL
    ? (value as MaterialLanguage)
    : null;
}

export function parseMaterialStatus(value: unknown): MaterialStatus {
  return typeof value === "string" && value in MATERIAL_STATUS_LABEL
    ? (value as MaterialStatus)
    : DEFAULT_MATERIAL_STATUS;
}

// 숫자 3, 문자열 "3" 모두 허용한다. 1~5 정수가 아니면 미평가(null).
export function parseMaterialRelevance(
  value: unknown
): MaterialRelevance | null {
  const num = typeof value === "string" ? Number(value.trim()) : value;
  return typeof num === "number" && Number.isInteger(num) && num >= 1 && num <= 5
    ? (num as MaterialRelevance)
    : null;
}

// 발행 연도 칸은 "2025.8.22"처럼 적힐 수 있어 앞의 네 자리만 연도로 본다. 없으면 null.
export function materialYear(material: Pick<ResearchMaterial, "year">): string | null {
  return /^(\d{4})/.exec(material.year)?.[1] ?? null;
}

/**
 * DOI 정규화. "10.xxxx/…", "https://doi.org/10.xxxx/…", "http://dx.doi.org/…", "doi:10.xxxx/…" 모두 받아
 * 접두어만 떼고 나머지(대소문자 포함)는 그대로 둔다. DOI 형식(10.숫자4~9자리/…)이 아니면 null.
 * DOI를 만들거나 추측하지 않는다.
 */
export function normalizeDoi(value: string): string | null {
  let v = value.trim();
  if (!v) return null;
  if (/%[0-9a-f]{2}/i.test(v)) {
    try {
      v = decodeURIComponent(v);
    } catch {
      // 잘못된 %인코딩이면 원문 그대로 검사한다
    }
  }
  v = v
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .trim();
  return /^10\.\d{4,9}\/\S+$/.test(v) ? v : null;
}

/**
 * 상세 서지정보 한 줄 요약(화면 표시용, 인용 스타일 아님). 예) "한국식생활문화학회지 38(2) · 115-130쪽 · 서울: 가상출판사".
 * 값이 하나도 없으면 빈 문자열.
 */
export function biblioSummary(
  m: Pick<ResearchMaterial, "journalName" | "volume" | "issue" | "pages" | "publisher" | "publicationPlace">
): string {
  const volumeIssue = m.volume ? (m.issue ? `${m.volume}(${m.issue})` : m.volume) : m.issue ? `(${m.issue})` : "";
  const journal = [m.journalName, volumeIssue].filter(Boolean).join(" ");
  const pages = m.pages ? (/^[\d\s,–-]+$/.test(m.pages) ? `${m.pages}쪽` : m.pages) : "";
  const publisher = [m.publicationPlace, m.publisher].filter(Boolean).join(": ");
  return [journal, pages, publisher].filter(Boolean).join(" · ");
}

/** 자료 검색에서 보는 항목. Library 화면과 AI 글쓰기 자료 선택이 같은 규칙을 쓴다. */
export type MaterialSearchFields = Pick<
  ResearchMaterial,
  "title" | "authors" | "keywords" | "tags" | "abstract" | "journalName" | "publisher" | "doi"
>;

/** 검색어의 모든 단어(공백 구분, 대소문자 무시)가 들어 있는 자료인지. 검색어가 비면 true. */
export function materialMatchesSearch(material: MaterialSearchFields, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [
    material.title,
    material.authors,
    material.keywords,
    material.tags,
    material.abstract,
    material.journalName,
    material.publisher,
    material.doi,
  ]
    .join("\n")
    .toLowerCase();
  // 여러 단어를 입력하면 모든 단어가 들어 있는 자료만 보여 준다.
  return words.every((word) => haystack.includes(word));
}

/** doi.org 주소(화면 링크용). */
export function doiUrl(doi: string): string {
  return `https://doi.org/${encodeURI(doi)}`;
}

/** DOI 비교용 키(DOI는 대소문자를 구분하지 않는다). */
export function doiKey(doi: string): string {
  return doi.trim().toLowerCase();
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * db.json에서 읽은 자료 한 건을 현재 ResearchMaterial 형태로 맞춘다.
 * 확장 항목이 없던 기존 자료도 오류 없이 다룰 수 있도록 빠진 값은 기본값으로 채우고,
 * 원본에 있던 값(알 수 없는 추가 필드 포함)은 그대로 둔다.
 * 반환값만 바뀌고 저장된 파일은 수정하지 않는다.
 */
export function normalizeMaterial(raw: ResearchMaterial): ResearchMaterial {
  const data = raw as unknown as Record<string, unknown>;
  return {
    ...raw,
    title: asString(data.title),
    authors: asString(data.authors),
    year: asString(data.year),
    keywords: asString(data.keywords),
    abstract: asString(data.abstract),
    memo: asString(data.memo),
    materialType: parseMaterialType(data.materialType),
    language: parseMaterialLanguage(data.language),
    source: asString(data.source),
    url: asString(data.url),
    tags: asString(data.tags),
    relevance: parseMaterialRelevance(data.relevance),
    status: parseMaterialStatus(data.status),
    excerpt: asString(data.excerpt),
    chapterSection: asString(data.chapterSection),
    journalName: asString(data.journalName),
    volume: asString(data.volume),
    issue: asString(data.issue),
    pages: asString(data.pages),
    doi: asString(data.doi),
    publisher: asString(data.publisher),
    publicationPlace: asString(data.publicationPlace),
  };
}
