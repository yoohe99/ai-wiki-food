import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";

const SECTION_FILE_PATTERN = /^Contents\/section\d+\.xml$/;

export interface SecPrFixSectionResult {
  path: string;
  changed: boolean;
  reason?: string;
}

export interface SecPrFixResult {
  sections: SecPrFixSectionResult[];
}

/**
 * hwpx-js(현재 버전)가 생성하는 section*.xml에서 확인된 두 가지 구조적
 * 호환성 문제를 안전하게 고친다.
 *   1) <hs:secPr>을 <hs:sec>의 직계 자식(문단들의 형제 요소)으로, hs:
 *      네임스페이스로 두는 문제 — 실제 OWPML 레퍼런스 기준으로는 secPr이
 *      "첫 번째 문단의 첫 번째 run 안"에 hp: 네임스페이스로 들어가야 한다.
 *   2) 텍스트 태그명을 <hp:runText>로 잘못 생성하는 문제 — 올바른 이름은
 *      <hp:t>다. 이 두 가지가 실제 한글 프로그램이 파일을 열지 못하거나
 *      내용을 인식하지 못하는 원인일 가능성이 매우 높다.
 *
 * 이 함수는 hwpx-js의 패키지 코드(node_modules)는 전혀 건드리지 않고,
 * write()가 만든 최종 바이트를 받아 section*.xml만 안전하게 수정한다.
 * 예상한 구조와 정확히 일치할 때만 수정하고, 조금이라도 다르면 해당 파일은
 * 손대지 않고 원본을 그대로 둔다(정규식으로 무조건 치환하지 않음).
 */
export function fixSectionSecPrPlacement(
  hwpxBytes: Uint8Array
): { bytes: Uint8Array; result: SecPrFixResult } {
  const sectionResults: SecPrFixSectionResult[] = [];

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(hwpxBytes);
  } catch {
    // 압축 해제 자체가 안 되면 원본을 그대로 반환한다(안전한 폴백).
    return { bytes: hwpxBytes, result: { sections: sectionResults } };
  }

  let anyChanged = false;
  const rebuiltZippable: Zippable = {};

  for (const path of Object.keys(unzipped)) {
    const bytes = unzipped[path];

    if (path === "mimetype") {
      // mimetype은 항상 첫 엔트리·비압축을 유지해야 한다.
      rebuiltZippable[path] = [bytes, { level: 0 }];
      continue;
    }

    if (!SECTION_FILE_PATTERN.test(path)) {
      rebuiltZippable[path] = bytes;
      continue;
    }

    const xml = strFromU8(bytes);
    const secPrFixed = fixSectionXml(xml);
    const textTagFixed = fixRunTextTagName(secPrFixed.xml);
    const fileChanged = secPrFixed.changed || textTagFixed.changed;

    sectionResults.push({
      path,
      changed: fileChanged,
      reason: [secPrFixed.reason, textTagFixed.reason]
        .filter(Boolean)
        .join(" / ") || undefined,
    });

    if (fileChanged) {
      anyChanged = true;
      rebuiltZippable[path] = strToU8(textTagFixed.xml);
    } else {
      rebuiltZippable[path] = bytes;
    }
  }

  if (!anyChanged) {
    // 아무 것도 바뀌지 않았다면 원본 바이트를 그대로 반환해
    // 불필요한 재압축으로 인한 차이를 만들지 않는다.
    return { bytes: hwpxBytes, result: { sections: sectionResults } };
  }

  const bytes = zipSync(rebuiltZippable);
  return { bytes, result: { sections: sectionResults } };
}

/**
 * 하나의 section*.xml 문자열에서 <hs:secPr> 블록을 찾아, 예상한 정확한 구조와
 * 일치할 때만 <hp:secPr>로 변환해 첫 문단의 첫 run 안으로 옮긴다.
 * 조건이 하나라도 어긋나면 원본 문자열을 그대로 반환한다.
 */
function fixSectionXml(xml: string): {
  xml: string;
  changed: boolean;
  reason?: string;
} {
  // 1) <hs:secPr>이 정확히 1개만 있어야 한다.
  const secPrOpenCount = (xml.match(/<hs:secPr\b/g) ?? []).length;
  if (secPrOpenCount !== 1) {
    return {
      xml,
      changed: false,
      reason: `<hs:secPr> 개수가 예상(1개)과 다름: ${secPrOpenCount}개`,
    };
  }

  // 2) 이미 <hp:secPr>이 있다면(다른 구조이거나 이미 처리된 파일) 건드리지 않는다.
  if (/<hp:secPr\b/.test(xml)) {
    return {
      xml,
      changed: false,
      reason: "이미 <hp:secPr>이 존재함 — 중복 처리를 막기 위해 건드리지 않음",
    };
  }

  // 3) <hs:sec ...> 여는 태그 → <hs:secPr>...</hs:secPr> → 첫 <hp:p ...><hp:run ...>
  //    순서가 공백(줄바꿈 포함)만 사이에 두고 정확히 이어지는지 확인한다.
  const structureMatch = xml.match(
    /^([\s\S]*?<hs:sec\b[^>]*>)\s*(<hs:secPr\b[\s\S]*?<\/hs:secPr>)\s*(<hp:p\b[^>]*>\s*<hp:run\b[^>]*>)/
  );
  if (!structureMatch) {
    return {
      xml,
      changed: false,
      reason:
        "<hs:sec> → <hs:secPr> → 첫 <hp:p>/<hp:run> 순서가 예상 구조와 다름",
    };
  }

  const [fullMatch, secOpenTag, secPrBlock, firstRunOpen] = structureMatch;
  const rest = xml.slice(fullMatch.length);

  // 4) secPr 블록 내부의 hs: 접두사를 전부 hp:로 변환한다(자식 요소 포함).
  //    이 블록 안에는 hs:secPr/hs:pagePr/hs:pageMargin 등만 있고 다른 블록을
  //    다시 열지 않으므로, 이 범위로 한정된 치환은 안전하다.
  if (!/^<hs:secPr\b/.test(secPrBlock) || !/<\/hs:secPr>$/.test(secPrBlock)) {
    return {
      xml,
      changed: false,
      reason: "secPr 블록 경계 추출이 예상과 다름",
    };
  }
  const convertedSecPr = secPrBlock
    .replace(/<hs:/g, "<hp:")
    .replace(/<\/hs:/g, "</hp:");

  // 5) secPr을 제거한 자리는 비우고, 첫 run의 여는 태그 바로 뒤에 삽입한다.
  const rebuilt = secOpenTag + "\n" + firstRunOpen + convertedSecPr + rest;

  // 6) 최종 결과를 다시 검증한다: hp:secPr 정확히 1개, hs:secPr 0개.
  const finalHpCount = (rebuilt.match(/<hp:secPr\b/g) ?? []).length;
  const finalHsCount = (rebuilt.match(/<hs:secPr\b/g) ?? []).length;
  if (finalHpCount !== 1 || finalHsCount !== 0) {
    return {
      xml,
      changed: false,
      reason: "변환 후 검증 실패(hp:secPr/hs:secPr 개수 불일치) — 원본 유지",
    };
  }

  return { xml: rebuilt, changed: true };
}

/**
 * hwpx-js(현재 버전)는 문단 run의 텍스트 태그명을 <hp:runText>로 생성하지만,
 * 신뢰할 수 있는 실전 호환성 레퍼런스(OWPML 스펙 기반)를 확인한 결과 올바른
 * 태그명은 <hp:t>다. 이 이름 불일치가 한글 프로그램이 텍스트를 전혀 인식하지
 * 못하거나 파일을 손상된 것으로 처리하는 원인일 가능성이 매우 높다.
 *
 * <hp:runText>, </hp:runText>, <hp:runText/> 세 가지 패턴만 존재하고 중첩되지
 * 않으므로, 이 이름 자체를 전역적으로 <hp:t>로 바꾸는 것은 단순한 1:1
 * 리네이밍이라 안전하다. 다만 이미 <hp:t>가 있는 경우(예상과 다른 구조)는
 * 중복 처리를 막기 위해 건드리지 않는다.
 */
function fixRunTextTagName(xml: string): {
  xml: string;
  changed: boolean;
  reason?: string;
} {
  if (/<hp:t\b/.test(xml)) {
    return {
      xml,
      changed: false,
      reason: "이미 <hp:t>가 존재함 — 중복 처리를 막기 위해 건드리지 않음",
    };
  }

  const runTextCount = (xml.match(/<hp:runText\b/g) ?? []).length;
  if (runTextCount === 0) {
    return { xml, changed: false };
  }

  const rebuilt = xml
    .replace(/<hp:runText\/>/g, "<hp:t/>")
    .replace(/<hp:runText>/g, "<hp:t>")
    .replace(/<\/hp:runText>/g, "</hp:t>");

  // 치환 후 <hp:runText>가 하나도 남지 않았는지, <hp:t>가 정확히 같은
  // 개수만큼 생겼는지 확인한다. 어긋나면 원본을 그대로 유지한다.
  const remainingRunText = (rebuilt.match(/<hp:runText\b/g) ?? []).length;
  const newTCount = (rebuilt.match(/<hp:t\b/g) ?? []).length;
  if (remainingRunText !== 0 || newTCount !== runTextCount) {
    return {
      xml,
      changed: false,
      reason: "runText → t 치환 후 개수 불일치 — 원본 유지",
    };
  }

  return { xml: rebuilt, changed: true };
}
