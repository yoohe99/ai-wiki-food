import { parseCsv, toCsvCell } from "@/lib/materialImport/csv";
import {
  doiKey,
  normalizeDoi,
  MATERIAL_LANGUAGE_LABEL,
  MATERIAL_STATUS_LABEL,
  MATERIAL_TYPE_LABEL,
  parseMaterialRelevance,
  parseMaterialStatus,
} from "@/lib/materials";
import type {
  MaterialLanguage,
  MaterialStatus,
  MaterialType,
  NewResearchMaterialInput,
  ResearchMaterial,
} from "@/lib/types";

// CSV 일괄 등록: 해석 → 행별 검증 → 중복 검사 → 미리보기. 순수 함수만 두고 저장은 하지 않는다.
// 화면(미리보기)과 서버(최종 등록 직전 재검사)가 같은 함수를 쓴다.

export const IMPORT_COLUMNS = [
  "title",
  "authors",
  "year",
  "materialType",
  "language",
  "source",
  "url",
  "doi",
  "keywords",
  "abstract",
  "excerpt",
  "memo",
  "tags",
  "relevance",
  "status",
  // 상세 서지정보(STEP 10-4). 예전 양식(이 열이 없는 CSV)도 그대로 받는다.
  "journalName",
  "volume",
  "issue",
  "pages",
  "publisher",
  "publicationPlace",
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

export const IMPORT_MAX_ROWS = 1000;
// 서버 액션 요청 본문 기본 한도(1MB) 안에 들어오도록 파일 크기를 제한한다.
export const IMPORT_MAX_BYTES = 900 * 1024;
export const IMPORT_MIN_YEAR = 1800;

export type ImportRowStatus = "ok" | "error" | "duplicate";

export interface ImportRow {
  line: number; // CSV 파일의 줄 번호
  status: ImportRowStatus;
  title: string;
  year: string;
  authors: string;
  materialTypeLabel: string;
  doi: string; // 접두어를 뗀 DOI(대소문자 유지, 없으면 "")
  reasons: string[]; // 오류·중복 이유
  warnings: string[]; // 등록은 되지만 알아둘 점
  input?: NewResearchMaterialInput; // status가 ok일 때만
}

export type ImportAnalysis =
  | { ok: false; message: string }
  | {
      ok: true;
      rows: ImportRow[];
      counts: { total: number; ok: number; error: number; duplicate: number };
      unknownColumns: string[];
    };

// ── 값 정규화 ─────────────────────────────────────────────────

/** 비교용 제목: 유니코드 정규화(NFKC), 소문자, 공백·문장부호 제거. 한글·한자·영문·숫자만 남긴다. */
export function normalizeTitle(title: string): string {
  return title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/** DOI 정규화(공용 함수 재수출). 접두어만 떼고 대소문자는 유지한다. 형식이 아니면 null. */
export { normalizeDoi };

/**
 * 기존 자료의 DOI 비교 키(소문자). doi 칸을 먼저 보고, 없으면(10-4 이전 자료) URL에 들어 있는
 * doi.org 주소나 DOI를 찾는다.
 */
export function doiFromMaterial(material: Pick<ResearchMaterial, "url"> & { doi?: string }): string | null {
  const stored = material.doi ? normalizeDoi(material.doi) : null;
  if (stored) return doiKey(stored);
  let url = material.url ?? "";
  try {
    url = decodeURIComponent(url);
  } catch {
    // 잘못된 %인코딩이면 원문 그대로 본다
  }
  const match = /10\.\d{4,9}\/[^\s?#"<>]+/i.exec(url);
  return match ? match[0].replace(/[.,;)]+$/, "").toLowerCase() : null;
}

function yearKey(year: string): string {
  return /^(\d{4})/.exec(year.trim())?.[1] ?? "";
}

// 코드값("journal-article")과 화면 이름("학술논문") 모두 받는다. 대소문자·앞뒤 공백 무시.
function pickByCodeOrLabel<T extends string>(value: string, labels: Record<T, string>): T | null {
  const v = value.trim().toLowerCase();
  for (const [code, label] of Object.entries(labels) as [T, string][]) {
    if (code.toLowerCase() === v || label.toLowerCase() === v) return code;
  }
  return null;
}

// ── 분석 ─────────────────────────────────────────────────────

/**
 * CSV 글을 해석해 행마다 등록 가능·오류·중복을 판정한다. 아무것도 저장하지 않는다.
 * existing: 라이브러리 전체 자료(프로젝트와 관계없이 중복을 본다).
 */
export function analyzeImportCsv(
  text: string,
  existing: readonly ResearchMaterial[],
  now: Date = new Date()
): ImportAnalysis {
  if (!text.replace(/^﻿/, "").trim()) {
    return { ok: false, message: "CSV 파일이 비어 있습니다." };
  }
  const parsed = parseCsv(text);
  if (!parsed.ok) return { ok: false, message: `CSV 형식 오류: ${parsed.message}` };
  const [headerRow, ...dataRows] = parsed.rows;
  if (!headerRow) return { ok: false, message: "CSV 파일이 비어 있습니다." };

  // 머리글: 대소문자·앞뒤 공백 무시. title 열은 필수.
  const header = headerRow.cells.map((h) => h.trim());
  const columnIndex = new Map<ImportColumn, number>();
  const unknownColumns: string[] = [];
  header.forEach((name, index) => {
    const column = IMPORT_COLUMNS.find((c) => c.toLowerCase() === name.toLowerCase());
    if (column && !columnIndex.has(column)) columnIndex.set(column, index);
    else if (name) unknownColumns.push(name);
  });
  if (!columnIndex.has("title")) {
    return { ok: false, message: "CSV 첫 줄(머리글)에 title 열이 없습니다. 양식 파일의 머리글을 그대로 사용하세요." };
  }
  const nonEmptyRows = dataRows.filter((r) => r.cells.some((c) => c.trim() !== ""));
  if (nonEmptyRows.length === 0) {
    return { ok: false, message: "머리글 외에 등록할 자료가 없습니다." };
  }
  if (nonEmptyRows.length > IMPORT_MAX_ROWS) {
    return { ok: false, message: `한 번에 최대 ${IMPORT_MAX_ROWS}건까지 등록할 수 있습니다. (현재 ${nonEmptyRows.length}건)` };
  }

  const existingDois = new Map<string, ResearchMaterial>();
  const existingTitles = new Map<string, ResearchMaterial>();
  for (const m of existing) {
    const doi = doiFromMaterial(m);
    if (doi && !existingDois.has(doi)) existingDois.set(doi, m);
    const key = `${normalizeTitle(m.title)}|${yearKey(m.year)}`;
    if (normalizeTitle(m.title) && !existingTitles.has(key)) existingTitles.set(key, m);
  }
  const seenDois = new Map<string, number>();
  const seenTitles = new Map<string, { line: number; doi: string }>();
  const maxYear = now.getFullYear() + 1;

  const rows: ImportRow[] = nonEmptyRows.map((row) => {
    const get = (column: ImportColumn) => {
      const index = columnIndex.get(column);
      return index === undefined ? "" : (row.cells[index] ?? "").trim();
    };
    const reasons: string[] = [];
    const warnings: string[] = [];

    if (row.cells.length > header.length && row.cells.slice(header.length).some((c) => c.trim() !== "")) {
      reasons.push(`열 개수(${row.cells.length})가 머리글(${header.length})보다 많습니다. 쉼표가 들어간 칸은 큰따옴표로 감싸야 합니다.`);
    }

    const title = get("title");
    if (!title) reasons.push("제목(title)이 비어 있습니다.");

    const year = get("year");
    const yearDigits = yearKey(year);
    if (year && (!yearDigits || Number(yearDigits) < IMPORT_MIN_YEAR || Number(yearDigits) > maxYear)) {
      reasons.push(`발행 연도(year) "${year}"가 올바르지 않습니다. 2023처럼 ${IMPORT_MIN_YEAR}~${maxYear} 사이의 네 자리 연도로 시작해야 합니다.`);
    }

    const typeRaw = get("materialType");
    const materialType: MaterialType | null = typeRaw ? pickByCodeOrLabel(typeRaw, MATERIAL_TYPE_LABEL) : null;
    if (typeRaw && !materialType) reasons.push(`자료 유형(materialType) "${typeRaw}"을 알 수 없습니다.`);

    const langRaw = get("language");
    const language: MaterialLanguage | null = langRaw ? pickByCodeOrLabel(langRaw, MATERIAL_LANGUAGE_LABEL) : null;
    if (langRaw && !language) reasons.push(`언어(language) "${langRaw}"를 알 수 없습니다.`);

    const statusRaw = get("status");
    const statusCode: MaterialStatus | null = statusRaw ? pickByCodeOrLabel(statusRaw, MATERIAL_STATUS_LABEL) : null;
    if (statusRaw && !statusCode) reasons.push(`자료 상태(status) "${statusRaw}"를 알 수 없습니다.`);

    const relevanceRaw = get("relevance");
    const relevance = relevanceRaw ? parseMaterialRelevance(relevanceRaw) : null;
    if (relevanceRaw && !relevance) reasons.push(`관련도(relevance) "${relevanceRaw}"는 1~5 사이 정수여야 합니다.`);

    const url = get("url");
    if (url && !/^https?:\/\/\S+$/i.test(url)) reasons.push("URL은 http:// 또는 https://로 시작해야 합니다.");

    // DOI는 정식 doi 칸에 저장하고(URL과 별개), 비교는 소문자 키로 한다.
    const doiRaw = get("doi");
    const doi = doiRaw ? normalizeDoi(doiRaw) : null;
    if (doiRaw && !doi) {
      reasons.push(`DOI "${doiRaw}" 형식이 올바르지 않습니다(예: 10.1234/abcd, https://doi.org/10.1234/abcd, doi:10.1234/abcd).`);
    }
    const doiK = doi ? doiKey(doi) : "";

    const base = {
      line: row.line,
      title,
      year,
      authors: get("authors"),
      materialTypeLabel: materialType ? MATERIAL_TYPE_LABEL[materialType] : "",
      doi: doi ?? "",
      warnings,
    };
    if (reasons.length > 0) return { ...base, status: "error", reasons };

    // 중복 검사: ① DOI가 같으면 중복 ② 정규화한 제목+연도가 같으면 중복
    //   (단, 양쪽 모두 DOI가 있는데 서로 다르면 다른 자료로 본다)
    const titleKey = `${normalizeTitle(title)}|${yearDigits}`;
    const dupReasons: string[] = [];
    if (doiK && existingDois.has(doiK)) {
      dupReasons.push(`기존 자료 「${existingDois.get(doiK)!.title}」와 DOI가 같습니다.`);
    } else if (doiK && seenDois.has(doiK)) {
      dupReasons.push(`이 CSV의 ${seenDois.get(doiK)}번째 줄과 DOI가 같습니다.`);
    } else {
      const existingSame = existingTitles.get(titleKey);
      const existingDoi = existingSame ? doiFromMaterial(existingSame) : null;
      const fileSame = seenTitles.get(titleKey);
      if (existingSame && !(doiK && existingDoi && doiK !== existingDoi)) {
        dupReasons.push(`기존 자료 「${existingSame.title}」와 제목·발행 연도가 같습니다.`);
      } else if (fileSame && !(doiK && fileSame.doi && doiK !== fileSame.doi)) {
        dupReasons.push(`이 CSV의 ${fileSame.line}번째 줄과 제목·발행 연도가 같습니다.`);
      }
    }
    if (dupReasons.length > 0) return { ...base, status: "duplicate", reasons: dupReasons };

    if (doiK) seenDois.set(doiK, row.line);
    if (!seenTitles.has(titleKey)) seenTitles.set(titleKey, { line: row.line, doi: doiK });

    const input: NewResearchMaterialInput = {
      title,
      authors: get("authors"),
      year,
      keywords: get("keywords"),
      abstract: get("abstract"),
      memo: get("memo"),
      materialType,
      language,
      source: get("source"),
      url,
      tags: get("tags"),
      relevance,
      status: parseMaterialStatus(statusCode ?? ""),
      excerpt: get("excerpt"),
      chapterSection: "",
      journalName: get("journalName"),
      volume: get("volume"),
      issue: get("issue"),
      pages: get("pages"),
      doi: doi ?? "",
      publisher: get("publisher"),
      publicationPlace: get("publicationPlace"),
    };
    return { ...base, status: "ok", reasons: [], input };
  });

  const count = (s: ImportRowStatus) => rows.filter((r) => r.status === s).length;
  return {
    ok: true,
    rows,
    counts: { total: rows.length, ok: count("ok"), error: count("error"), duplicate: count("duplicate") },
    unknownColumns,
  };
}

/** 등록 가능한 행들의 지문. 미리보기와 최종 등록 시점의 결과가 같은지 확인하는 데 쓴다. */
export function importFingerprint(rows: readonly ImportRow[]): string {
  const text = rows
    .filter((r) => r.status === "ok")
    .map((r) => `${r.line}:${normalizeTitle(r.title)}|${r.year}|${r.doi}`)
    .join("\n");
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  return `${rows.filter((r) => r.status === "ok").length}-${hash.toString(16)}`;
}

/** 양식 파일(CSV, UTF-8 BOM 포함). 예시 2줄은 실제 자료가 아닌 가상 예시다. */
export function buildImportTemplate(): string {
  const example: Record<ImportColumn, string>[] = [
    {
      title: "김치 발효 미생물 연구(예시)",
      authors: "홍길동, 김예시",
      year: "2023",
      materialType: "학술논문",
      language: "한국어",
      source: "예시학술지 12(3)",
      url: "",
      doi: "https://doi.org/10.1234/example.2023.001",
      keywords: "김치, 발효",
      abstract: "초록에 쉼표, 따옴표(\"예시\")가 있어도 칸을 큰따옴표로 감싸면 됩니다.",
      excerpt: "",
      memo: "",
      tags: "예시",
      relevance: "4",
      status: "수집",
      journalName: "예시학술지",
      volume: "12",
      issue: "3",
      pages: "45-67",
      publisher: "",
      publicationPlace: "",
    },
    {
      title: "中韩饮食文化比较(示例)",
      authors: "王示例",
      year: "2021",
      materialType: "journal-article",
      language: "zh",
      source: "",
      url: "https://example.com/paper",
      doi: "",
      keywords: "",
      abstract: "",
      excerpt: "",
      memo: "",
      tags: "",
      relevance: "",
      status: "collected",
      journalName: "",
      volume: "",
      issue: "",
      pages: "",
      publisher: "示例出版社",
      publicationPlace: "北京",
    },
  ];
  const lines = [
    IMPORT_COLUMNS.join(","),
    ...example.map((row) => IMPORT_COLUMNS.map((c) => toCsvCell(row[c])).join(",")),
  ];
  return `﻿${lines.join("\r\n")}\r\n`;
}

// 화면 안내용: 선택지 값 목록
export const IMPORT_VALUE_HINTS = {
  materialType: Object.entries(MATERIAL_TYPE_LABEL).map(([code, label]) => `${code}(${label})`),
  language: Object.entries(MATERIAL_LANGUAGE_LABEL).map(([code, label]) => `${code}(${label})`),
  status: Object.entries(MATERIAL_STATUS_LABEL).map(([code, label]) => `${code}(${label})`),
};
