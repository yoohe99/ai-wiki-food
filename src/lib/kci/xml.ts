// 아주 작은 XML 해석기(KCI 응답 전용). 새 라이브러리를 설치하지 않기 위해 직접 만든다.
// 지원: XML 선언·처리 지시·주석·DOCTYPE 건너뛰기, CDATA, 기본 엔티티(&lt; &gt; &amp; &quot; &apos;)와
// 숫자 엔티티(&#123; &#x7B;), 속성(" 또는 '), 빈 요소(<a/>). 태그 짝이 맞지 않으면 오류를 돌려준다.
// 외부 엔티티·DTD는 해석하지 않는다(보안상 필요 없음).

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  text: string; // 이 요소 바로 아래의 글(자식 요소의 글은 포함하지 않음)
}

export type XmlParseResult = { ok: true; root: XmlElement } | { ok: false; message: string };

const NAMED_ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const NAME = /^[A-Za-z_:][\w.:-]*/;

/** XML 글을 요소 나무로 해석한다. 예외를 던지지 않는다. */
export function parseXml(input: string): XmlParseResult {
  const text = input.replace(/^﻿/, "");
  const root: XmlElement = { name: "#document", attrs: {}, children: [], text: "" };
  const stack: XmlElement[] = [root];
  let i = 0;
  const fail = (message: string): XmlParseResult => ({ ok: false, message: `${message} (위치 ${i})` });

  while (i < text.length) {
    const lt = text.indexOf("<", i);
    const chunk = lt === -1 ? text.slice(i) : text.slice(i, lt);
    if (chunk) {
      if (stack.length === 1) {
        if (chunk.trim()) return fail("최상위 요소 밖에 글이 있습니다");
      } else {
        stack[stack.length - 1].text += decodeEntities(chunk);
      }
    }
    if (lt === -1) break;
    i = lt;

    if (text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      if (end === -1) return fail("주석이 닫히지 않았습니다");
      i = end + 3;
    } else if (text.startsWith("<![CDATA[", i)) {
      const end = text.indexOf("]]>", i + 9);
      if (end === -1) return fail("CDATA가 닫히지 않았습니다");
      if (stack.length === 1) return fail("최상위 요소 밖에 CDATA가 있습니다");
      stack[stack.length - 1].text += text.slice(i + 9, end);
      i = end + 3;
    } else if (text.startsWith("<?", i)) {
      const end = text.indexOf("?>", i + 2);
      if (end === -1) return fail("처리 지시가 닫히지 않았습니다");
      i = end + 2;
    } else if (text.startsWith("<!", i)) {
      const end = text.indexOf(">", i + 2);
      if (end === -1) return fail("선언이 닫히지 않았습니다");
      i = end + 1;
    } else if (text.startsWith("</", i)) {
      const end = text.indexOf(">", i + 2);
      if (end === -1) return fail("닫는 태그가 끝나지 않았습니다");
      const name = text.slice(i + 2, end).trim();
      const open = stack[stack.length - 1];
      if (stack.length === 1 || open.name !== name) {
        return fail(`닫는 태그 </${name}>가 여는 태그 <${open.name}>와 맞지 않습니다`);
      }
      stack.pop();
      i = end + 1;
    } else {
      // 여는 태그: 이름, 속성들, 끝(> 또는 />)
      let j = i + 1;
      const nameMatch = NAME.exec(text.slice(j));
      if (!nameMatch) return fail("태그 이름이 올바르지 않습니다");
      const element: XmlElement = { name: nameMatch[0], attrs: {}, children: [], text: "" };
      j += nameMatch[0].length;
      let selfClosing = false;
      for (;;) {
        while (j < text.length && /\s/.test(text[j])) j++;
        if (j >= text.length) return fail(`<${element.name}> 태그가 끝나지 않았습니다`);
        if (text[j] === ">") {
          j++;
          break;
        }
        if (text.startsWith("/>", j)) {
          selfClosing = true;
          j += 2;
          break;
        }
        const attr = NAME.exec(text.slice(j));
        if (!attr) return fail(`<${element.name}>의 속성이 올바르지 않습니다`);
        j += attr[0].length;
        while (/\s/.test(text[j] ?? "")) j++;
        if (text[j] !== "=") return fail(`속성 ${attr[0]}에 값이 없습니다`);
        j++;
        while (/\s/.test(text[j] ?? "")) j++;
        const quote = text[j];
        if (quote !== '"' && quote !== "'") return fail(`속성 ${attr[0]}의 값에 따옴표가 없습니다`);
        const close = text.indexOf(quote, j + 1);
        if (close === -1) return fail(`속성 ${attr[0]}의 값이 닫히지 않았습니다`);
        element.attrs[attr[0]] = decodeEntities(text.slice(j + 1, close));
        j = close + 1;
      }
      if (stack.length === 1 && root.children.length > 0) return fail("최상위 요소가 두 개 이상입니다");
      stack[stack.length - 1].children.push(element);
      if (!selfClosing) stack.push(element);
      i = j;
    }
  }
  if (stack.length > 1) {
    return { ok: false, message: `<${stack[stack.length - 1].name}> 태그가 닫히지 않았습니다` };
  }
  if (root.children.length === 0) return { ok: false, message: "XML 요소가 없습니다" };
  return { ok: true, root: root.children[0] };
}

/** 이 요소 아래(모든 깊이)에서 이름이 같은 요소를 문서 순서대로 찾는다. */
export function findAll(element: XmlElement, name: string): XmlElement[] {
  const out: XmlElement[] = [];
  const walk = (e: XmlElement) => {
    for (const child of e.children) {
      if (child.name === name) out.push(child);
      walk(child);
    }
  };
  if (element.name === name) out.push(element);
  walk(element);
  return out;
}

/** 바로 아래 자식 중 이름이 같은 요소들. */
export function childrenNamed(element: XmlElement, name: string): XmlElement[] {
  return element.children.filter((c) => c.name === name);
}

/** 요소와 그 아래 모든 글을 이어 붙인 값(앞뒤 공백 제거). */
export function textContent(element: XmlElement | undefined): string {
  if (!element) return "";
  const parts: string[] = [element.text];
  for (const child of element.children) parts.push(textContent(child));
  return parts.join("").replace(/\s+/g, " ").trim();
}
