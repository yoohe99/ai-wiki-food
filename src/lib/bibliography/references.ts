import { splitAuthors } from "@/lib/bibliography/authors";
import { materialYear } from "@/lib/materials";
import type { MaterialType, ResearchMaterial } from "@/lib/types";

// 참고문헌 한 항목 만들기(순수 함수). 저장된 자료의 서지정보만 쓰고, 빠진 값은 채우지 않고 표시한다.
// 화면(자료 기반 글쓰기)과 앞으로 HWPX 출력이 같은 함수를 쓰도록, 입력은 ResearchMaterial의 일부 항목만 받는다.

/** 참고문헌을 만드는 데 쓰는 항목. ResearchMaterial을 그대로 넘겨도 된다. */
export type BibliographicSource = Pick<
  ResearchMaterial,
  | "title"
  | "authors"
  | "year"
  | "journalName"
  | "volume"
  | "issue"
  | "pages"
  | "doi"
  | "publisher"
  | "publicationPlace"
  | "url"
  | "source"
> & { materialType: MaterialType | null };

/** 참고문헌 형식 구분. 자료 유형에서 정해진다. */
export type ReferenceKind = "article" | "book" | "thesis" | "report" | "news" | "web" | "other";

export const REFERENCE_KIND_LABEL: Record<ReferenceKind, string> = {
  article: "학술논문",
  book: "단행본",
  thesis: "학위논문",
  report: "보고서",
  news: "뉴스",
  web: "웹 자료",
  other: "기타 자료",
};

export function referenceKind(type: MaterialType | null): ReferenceKind {
  switch (type) {
    case "journal-article":
      return "article";
    case "book":
      return "book";
    case "thesis":
      return "thesis";
    case "report":
      return "report";
    case "news":
      return "news";
    case "web":
      return "web";
    default:
      return "other"; // 영상·기타·유형 미지정
  }
}

/** 빠질 수 있는 서지 항목. */
export type ReferenceField =
  | "authors"
  | "year"
  | "title"
  | "journalName"
  | "volume"
  | "pages"
  | "publisher"
  | "url"
  | "materialType";

export const REFERENCE_FIELD_LABEL: Record<ReferenceField, string> = {
  authors: "저자",
  year: "발행 연도",
  title: "제목",
  journalName: "학술지명",
  volume: "권",
  pages: "페이지",
  publisher: "출판사·발행 기관",
  url: "URL",
  materialType: "자료 유형",
};

/** 유형별로 있어야 하는 항목(이 항목이 비면 '서지정보 불완전'). */
export const REQUIRED_FIELDS: Record<ReferenceKind, ReferenceField[]> = {
  article: ["authors", "year", "title", "journalName", "volume", "pages"],
  book: ["authors", "year", "title", "publisher"],
  thesis: ["authors", "year", "title", "publisher"],
  report: ["authors", "year", "title", "publisher"],
  news: ["year", "title", "journalName"],
  web: ["title", "url"],
  other: ["authors", "year", "title", "materialType"],
};

/** 유형에 따라 다르게 부르는 항목 이름(화면 안내용). */
export function fieldLabel(field: ReferenceField, kind: ReferenceKind): string {
  if (field === "publisher") {
    if (kind === "thesis") return "학위 수여 기관";
    if (kind === "report") return "발행 기관";
    if (kind === "book") return "출판사";
  }
  if (field === "journalName" && kind === "news") return "매체명";
  return REFERENCE_FIELD_LABEL[field];
}

function filled(value: string | null | undefined): boolean {
  return !!value && value.trim() !== "";
}

/** 유형에 꼭 필요한데 비어 있는 항목. */
export function missingFields(source: BibliographicSource): ReferenceField[] {
  const kind = referenceKind(source.materialType);
  return REQUIRED_FIELDS[kind].filter((field) => {
    if (field === "materialType") return source.materialType === null;
    if (field === "year") return materialYear(source) === null;
    return !filled(source[field]);
  });
}

/** 빠진 항목 자리에 남기는 표시. 복사한 글에서도 빠진 곳이 보이도록 한다. */
export function missingMark(field: ReferenceField, kind: ReferenceKind): string {
  return `[${fieldLabel(field, kind)} 확인 필요]`;
}

function endWithPeriod(text: string): string {
  const t = text.trim();
  return /[.?!。]$/.test(t) ? t : `${t}.`;
}

/**
 * 참고문헌 한 항목. 특정 학술지 투고 규정이 아니라, 유형별로 항목 순서를 정리한 일반 형식이다.
 *  학술논문: 저자 (연도). 제목. 학술지명, 권(호), 페이지. https://doi.org/DOI
 *  단행본:   저자 (연도). 제목 (권). 발행지: 출판사. DOI
 *  학위논문: 저자 (연도). 제목 (학위논문). 학위 수여 기관. DOI
 *  보고서:   저자 (연도). 제목 (보고서). 발행지: 발행 기관. URL
 *  뉴스:     저자 (연도). 제목. 매체명, 페이지. URL
 *  웹 자료:  저자 (연도). 제목. 사이트·출처. URL
 * 꼭 필요한 항목이 비면 "[학술지명 확인 필요]"처럼 표시하고, 선택 항목이 비면 생략한다.
 */
export function formatReference(source: BibliographicSource): string {
  const kind = referenceKind(source.materialType);
  const missing = new Set(missingFields(source));
  const mark = (field: ReferenceField) => missingMark(field, kind);
  const val = (field: ReferenceField, value: string) =>
    filled(value) ? value.trim() : missing.has(field) ? mark(field) : "";

  const authorNames = splitAuthors(source.authors);
  const author = authorNames.length > 0 ? authorNames.join(", ") : missing.has("authors") ? mark("authors") : "";
  const year = materialYear(source) ?? (missing.has("year") ? mark("year") : "연도 미상");
  const title = val("title", source.title);
  const doi = filled(source.doi) ? `https://doi.org/${source.doi.trim()}` : "";
  const url = filled(source.url) ? source.url.trim() : "";
  const link = doi || url;
  const place = source.publicationPlace?.trim() ?? "";
  const publisher = val("publisher", source.publisher);
  const placePublisher = [place, publisher].filter(Boolean).join(": ");

  // 저자가 없고 필수도 아닌 유형(뉴스·웹)은 제목을 앞에 둔다.
  const head = author ? `${author} (${year}). ${endWithPeriod(title)}` : `${endWithPeriod(title)} (${year}).`;
  const parts: string[] = [head];

  switch (kind) {
    case "article": {
      const journal = val("journalName", source.journalName);
      const volume = val("volume", source.volume);
      const volumeIssue = filled(source.issue) ? `${volume}(${source.issue.trim()})` : volume;
      const pages = val("pages", source.pages);
      parts.push(endWithPeriod([journal, volumeIssue, pages].filter(Boolean).join(", ")));
      break;
    }
    case "book": {
      if (filled(source.volume)) parts[0] = `${parts[0].replace(/\.$/, "")} (${source.volume.trim()}권).`;
      if (placePublisher) parts.push(endWithPeriod(placePublisher));
      break;
    }
    case "thesis":
      parts[0] = `${parts[0].replace(/\.$/, "")} (학위논문).`;
      if (placePublisher) parts.push(endWithPeriod(placePublisher));
      break;
    case "report":
      parts[0] = `${parts[0].replace(/\.$/, "")} (보고서).`;
      if (placePublisher) parts.push(endWithPeriod(placePublisher));
      break;
    case "news": {
      const media = val("journalName", source.journalName);
      const pages = filled(source.pages) ? source.pages.trim() : "";
      parts.push(endWithPeriod([media, pages].filter(Boolean).join(", ")));
      break;
    }
    case "web":
    case "other": {
      const site = filled(source.journalName) ? source.journalName.trim() : filled(source.source) ? source.source.trim() : "";
      if (site) parts.push(endWithPeriod(site));
      if (kind === "web" && !url && missing.has("url")) parts.push(mark("url"));
      break;
    }
  }
  if (link) parts.push(link);
  return parts.filter(Boolean).join(" ");
}

/** 정렬 묶음: 한글로 시작 → 한자 → 로마자 → 그 밖(국문 문헌을 먼저 싣는 관례). */
function scriptGroup(text: string): number {
  const c = text.trim().charAt(0);
  if (/[\u1100-\u11FF\u3131-\u318E\uAC00-\uD7A3]/.test(c)) return 0; // 한글 자모·음절
  if (/[\u3400-\u9FFF\uF900-\uFAFF]/.test(c)) return 1;
  if (/[A-Za-z]/.test(c)) return 2;
  return 3;
}

/** 참고문헌 정렬 기준(첫 저자, 없으면 제목 → 연도 → 제목). */
export function referenceSortKey(source: BibliographicSource): string {
  const first = splitAuthors(source.authors)[0] ?? source.title;
  return `${first}\u0000${materialYear(source) ?? "9999"}\u0000${source.title}`;
}

/** 한글 → 한자 → 로마자 묶음 순서로, 같은 묶음 안에서는 저자·연도·제목 순으로 정렬한다. */
export function compareReferences(a: BibliographicSource, b: BibliographicSource): number {
  const ka = referenceSortKey(a), kb = referenceSortKey(b);
  return scriptGroup(ka) - scriptGroup(kb) || ka.localeCompare(kb, "ko");
}
