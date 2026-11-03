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
  };
}
