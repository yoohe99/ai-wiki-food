import {
  DEFAULT_AUTHOR_RULES,
  inTextAuthors,
  splitAuthors,
  type AuthorRules,
} from "@/lib/bibliography/authors";
import {
  compareReferences,
  formatReference,
  type BibliographicSource,
} from "@/lib/bibliography/references";
import { materialYear } from "@/lib/materials";

// 인용 스타일(순수 함수). 스타일마다 '본문 인용 표기'와 '참고문헌 순서·번호'만 다르고,
// 참고문헌 한 항목의 내용은 references.ts의 formatReference를 함께 쓴다.
// 새 스타일(APA, Chicago 등)은 CitationStyle을 하나 더 만들어 CITATION_STYLES에 넣으면 된다.
// 특정 학술지 투고 규정과 완전히 같다고 보장하지 않는다.

/** 인용된 자료 하나. key는 자료 id처럼 자료마다 하나뿐인 값이다. */
export interface CitationEntry {
  key: string;
  source: BibliographicSource;
}

/** 스타일이 인용 목록을 보고 정한 결과. */
export interface PreparedCitations {
  /** 참고문헌에 실을 순서(key 목록) */
  order: string[];
  /** 본문에 넣을 인용 표기. 한 자리에 여러 자료를 함께 인용할 수 있다. */
  inText(keys: string[]): string;
  /** 참고문헌 항목 앞에 붙는 표시(번호 방식의 "[1]" 등). 없으면 "" */
  referenceLabel(key: string): string;
  /** 참고문헌 항목 본문 */
  referenceText(key: string): string;
}

export interface CitationStyle {
  id: string;
  label: string;
  description: string;
  /** entries는 본문에서 처음 인용된 순서다. */
  prepare(entries: CitationEntry[]): PreparedCitations;
}

/** 저자가 없을 때 본문 인용에 쓰는 짧은 제목(사실을 만들지 않고 자료 제목을 그대로 줄인다). */
function shortTitle(title: string): string {
  const chars = Array.from(title.trim());
  if (chars.length === 0) return "「제목 없음」";
  return `「${chars.length > 15 ? `${chars.slice(0, 15).join("")}…` : chars.join("")}」`;
}

/** 저자-연도 방식: (김철수, 2024), (김철수·이영희, 2024), (김철수 외, 2024), 여러 자료는 "; "로 잇는다. */
export function createAuthorYearStyle(rules: AuthorRules = DEFAULT_AUTHOR_RULES): CitationStyle {
  return {
    id: "author-year",
    label: "저자-연도",
    description: "(저자, 연도) 형식. 참고문헌은 저자·연도 순으로 정렬합니다.",
    prepare(entries) {
      const byKey = new Map(entries.map((e) => [e.key, e]));
      const order = [...entries].sort((a, b) => compareReferences(a.source, b.source)).map((e) => e.key);

      // 같은 저자 표기·같은 연도의 서로 다른 자료는 연도 뒤에 a, b …를 붙여 구분한다.
      const base = new Map<string, { author: string; year: string | null }>();
      for (const e of entries) {
        const names = splitAuthors(e.source.authors);
        base.set(e.key, {
          author: names.length > 0 ? inTextAuthors(names, rules) : shortTitle(e.source.title),
          year: materialYear(e.source),
        });
      }
      const suffix = new Map<string, string>();
      const groups = new Map<string, string[]>();
      for (const key of order) {
        const b = base.get(key)!;
        if (!b.year) continue;
        const g = `${b.author}\u0000${b.year}`;
        groups.set(g, [...(groups.get(g) ?? []), key]);
      }
      for (const keys of groups.values()) {
        if (keys.length > 1) keys.forEach((key, i) => suffix.set(key, String.fromCharCode(97 + (i % 26))));
      }
      const label = (key: string) => {
        const b = base.get(key)!;
        return `${b.author}, ${b.year ? `${b.year}${suffix.get(key) ?? ""}` : "연도 미상"}`;
      };

      return {
        order,
        inText: (keys) => {
          const list = keys.filter((k) => byKey.has(k));
          return list.length > 0 ? `(${list.map(label).join("; ")})` : "";
        },
        referenceLabel: () => "",
        referenceText: (key) => {
          const text = formatReference(byKey.get(key)!.source);
          // 연도에 a, b를 붙였으면 참고문헌에도 같은 표기를 쓴다.
          const s = suffix.get(key);
          const year = base.get(key)?.year;
          return s && year ? text.replace(`(${year})`, `(${year}${s})`) : text;
        },
      };
    },
  };
}

/** 이어지는 번호를 묶는다. [1, 2, 3, 5] → "1–3, 5" */
function compressNumbers(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    out.push(j - i >= 2 ? `${sorted[i]}–${sorted[j]}` : j > i ? `${sorted[i]}, ${sorted[j]}` : `${sorted[i]}`);
    i = j;
  }
  return out.join(", ");
}

/** 번호 방식: 본문에 처음 인용된 순서대로 [1], [2] …, 여러 자료는 [1, 3], 이어지면 [1–3]. */
export function createNumericStyle(): CitationStyle {
  return {
    id: "numeric",
    label: "번호",
    description: "[1] 형식. 본문에 처음 인용된 순서대로 번호를 매깁니다.",
    prepare(entries) {
      const byKey = new Map(entries.map((e) => [e.key, e]));
      const number = new Map(entries.map((e, i) => [e.key, i + 1]));
      return {
        order: entries.map((e) => e.key),
        inText: (keys) => {
          const nums = keys.map((k) => number.get(k)).filter((n): n is number => n !== undefined);
          return nums.length > 0 ? `[${compressNumbers(nums)}]` : "";
        },
        referenceLabel: (key) => `[${number.get(key)}]`,
        referenceText: (key) => formatReference(byKey.get(key)!.source),
      };
    },
  };
}

export const CITATION_STYLES = {
  "author-year": createAuthorYearStyle(),
  numeric: createNumericStyle(),
} satisfies Record<string, CitationStyle>;

export type CitationStyleId = keyof typeof CITATION_STYLES;

export const CITATION_STYLE_IDS = Object.keys(CITATION_STYLES) as CitationStyleId[];

/**
 * 참고문헌 목록 줄. 화면 밖(예: 앞으로의 HWPX 출력)에서 쓰기 위한 입구다.
 * ResearchMaterial을 그대로 넘길 수 있다(BibliographicSource는 그 일부 항목).
 * entries는 본문에 처음 인용된 순서로 넘긴다(번호 방식의 번호가 이 순서를 따른다).
 */
export function buildReferenceList(
  entries: CitationEntry[],
  styleId: CitationStyleId
): { key: string; label: string; text: string }[] {
  const prepared = CITATION_STYLES[styleId].prepare(entries);
  return prepared.order.map((key) => ({
    key,
    label: prepared.referenceLabel(key),
    text: prepared.referenceText(key),
  }));
}
