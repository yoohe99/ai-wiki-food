// CSV 해석(외부 라이브러리 없이). RFC 4180 규칙을 따른다.
// - UTF-8 BOM 제거
// - 큰따옴표로 감싼 칸 안의 쉼표·줄바꿈·따옴표("")를 그대로 읽는다
// - 줄바꿈은 \r\n, \n, \r 모두 허용
// - 완전히 빈 줄은 건너뛴다
// 형식이 깨진 경우(닫히지 않은 따옴표, 닫는 따옴표 뒤의 다른 글자)는 줄 번호와 함께 오류를 돌려준다.

export interface CsvRow {
  line: number; // 이 행이 시작되는 파일의 줄 번호(1부터, 머리글 포함)
  cells: string[];
}

export type CsvParseResult =
  | { ok: true; rows: CsvRow[] }
  | { ok: false; message: string };

export function parseCsv(text: string): CsvParseResult {
  const src = text.startsWith("﻿") ? text.slice(1) : text;
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let line = 1; // 현재 읽는 위치의 줄 번호
  let rowStart = 1;
  let inQuotes = false;
  let quoteStartLine = 0;
  let afterQuote = false; // 닫는 따옴표 바로 뒤(쉼표·줄바꿈만 올 수 있음)
  let cellTouched = false; // 빈 줄 판정용: 이 행에 글자나 구분자가 있었는지

  const endRow = () => {
    cells.push(cell);
    if (cellTouched || cells.length > 1 || cell !== "") rows.push({ line: rowStart, cells });
    cells = [];
    cell = "";
    afterQuote = false;
    cellTouched = false;
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        if (ch === "\n" || (ch === "\r" && src[i + 1] !== "\n")) line++;
        cell += ch;
      }
      continue;
    }
    if (ch === ",") {
      cells.push(cell);
      cell = "";
      afterQuote = false;
      cellTouched = true;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRow();
      line++;
      rowStart = line;
      continue;
    }
    if (afterQuote) {
      return { ok: false, message: `${line}번째 줄: 닫는 큰따옴표 뒤에 쉼표나 줄바꿈이 아닌 글자가 있습니다.` };
    }
    if (ch === '"' && cell === "") {
      inQuotes = true;
      quoteStartLine = line;
      cellTouched = true;
      continue;
    }
    cell += ch;
    cellTouched = true;
  }
  if (inQuotes) {
    return { ok: false, message: `${quoteStartLine}번째 줄에서 시작한 큰따옴표가 닫히지 않았습니다.` };
  }
  if (cell !== "" || cells.length > 0 || cellTouched) endRow();
  return { ok: true, rows };
}

/** CSV 한 칸으로 쓸 때 필요하면 큰따옴표로 감싼다(양식 파일 만들기용). */
export function toCsvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
