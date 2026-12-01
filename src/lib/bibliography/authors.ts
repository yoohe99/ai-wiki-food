// 저자 칸 해석과 본문 인용용 저자 표기(순수 함수). 저자 이름을 만들거나 고치지 않고,
// 사용자가 입력한 이름을 나누고 줄여 쓰기만 한다.

/** 저자 수에 따른 본문 인용 표기 규칙. 인용 스타일마다 따로 정할 수 있다. */
export interface AuthorRules {
  /** 저자 2명일 때 잇는 기호. 한글·한자 이름 / 로마자 이름 */
  twoJoiner: { cjk: string; latin: string };
  /** 이 수 이상이면 첫 저자만 쓰고 '외'를 붙인다. */
  etAlFrom: number;
  /** '외' 표기. 한글·한자 이름 / 로마자 이름 */
  etAl: { cjk: string; latin: string };
}

export const DEFAULT_AUTHOR_RULES: AuthorRules = {
  twoJoiner: { cjk: "·", latin: " & " },
  etAlFrom: 3,
  etAl: { cjk: " 외", latin: " et al." },
};

/**
 * 저자 칸을 사람(기관) 단위로 나눈다.
 * - 세미콜론(;)이 있으면 세미콜론으로만 나눈다("Smith, J.; Lee, K." 형식).
 * - 없으면 쉼표·가운뎃점·모점(、，)·" and "·"&"로 나눈다.
 * 빈 칸이면 빈 배열.
 */
export function splitAuthors(value: string): string[] {
  const text = (value ?? "").trim();
  if (!text) return [];
  const parts = text.includes(";") || text.includes("；")
    ? text.split(/[;；]/)
    : text.split(/\s*(?:[,，、·]|\s+and\s+|\s*&\s*)\s*/i);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** 로마자로 쓰인 이름인지(한글·한자가 하나도 없고 로마자가 있음). */
export function isLatinName(name: string): boolean {
  return /[A-Za-z]/.test(name) && !/[ㄱ-힝㐀-鿿豈-﫿]/.test(name);
}

/**
 * 본문 인용에 쓰는 이름. 한글·한자 이름과 기관명은 입력 그대로,
 * 로마자 이름은 성만 쓴다("Smith, John" → Smith, "John Smith" → Smith).
 */
export function citationName(name: string): string {
  if (!isLatinName(name)) return name;
  if (name.includes(",")) return name.split(",")[0].trim();
  const words = name.trim().split(/\s+/);
  return words[words.length - 1];
}

/** 본문 인용의 저자 부분. 저자가 없으면 빈 문자열. */
export function inTextAuthors(names: string[], rules: AuthorRules = DEFAULT_AUTHOR_RULES): string {
  if (names.length === 0) return "";
  const first = citationName(names[0]);
  if (names.length >= rules.etAlFrom) {
    return `${first}${isLatinName(names[0]) ? rules.etAl.latin : rules.etAl.cjk}`;
  }
  if (names.length === 1) return first;
  // 2명 이상이고 '외' 기준보다 적으면 모두 쓴다(2명 잇는 기호를 사이마다 쓴다).
  const allLatin = names.every(isLatinName);
  const joiner = allLatin ? rules.twoJoiner.latin : rules.twoJoiner.cjk;
  return names.map(citationName).join(joiner);
}
