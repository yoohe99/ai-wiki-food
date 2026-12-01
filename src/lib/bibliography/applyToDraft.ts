import { normalizeRef } from "@/lib/ai/analysis/citations";
import type {
  GroundedDraftResult,
  GroundedSentence,
  GroundedSource,
} from "@/lib/ai/writing/groundedTypes";
import {
  missingFields,
  referenceKind,
  type ReferenceField,
  type ReferenceKind,
} from "@/lib/bibliography/references";
import { CITATION_STYLES, type CitationStyleId } from "@/lib/bibliography/styles";

// 자료 기반 글쓰기 결과의 [M1] 근거 표기를 실제 서지정보의 본문 인용으로 바꾸고 참고문헌을 만든다(순수 함수).
// 원래 결과(GroundedDraftResult)는 바꾸지 않고 새 값을 돌려준다. [M1] 근거 확인 기능은 원래 결과를 그대로 쓴다.
//
// 규칙
// - 선택한 자료에 있는 번호만 인용으로 바꾼다. 없는 번호([M9])는 본문에서 지우고 인용하지 않는다.
// - '사용자 메모 기반' 문장은 연구자의 해석이라 논문 저자의 주장처럼 인용하지 않는다(표시만 남김).
// - 참고문헌에는 본문에서 실제로 인용된 자료만 한 번씩 넣는다. 자료 간 차이 목록은 본문이 아니므로 세지 않는다.

export interface ReferenceItem {
  materialId: string;
  refs: string[]; // 이 자료의 근거 번호(M1 등)
  label: string; // 번호 방식의 "[1]", 저자-연도 방식은 ""
  text: string;
  kind: ReferenceKind;
  missing: ReferenceField[]; // 비어 있는 필수 항목 → 서지정보 불완전
  citationCount: number; // 본문에서 인용된 문장 수
}

export type UncitedReason = "not-cited" | "memo-only";

export const UNCITED_REASON_LABEL: Record<UncitedReason, string> = {
  "not-cited": "본문에서 인용되지 않음",
  "memo-only": "사용자 메모 기반 문장에만 연결됨(논문 인용으로 넣지 않음)",
};

export interface CitedDraft {
  styleId: CitationStyleId;
  paragraphs: string[][]; // result.paragraphs와 같은 모양, 인용으로 바꾼 문장
  references: ReferenceItem[];
  uncited: { source: GroundedSource; reason: UncitedReason }[];
  bodyText: string;
  referencesText: string;
  fullText: string; // 본문 + 참고문헌(복사용)
}

/** 문장 안 [M1, M2] 묶음 하나를 해석한다. 근거 표기가 아니면 null. */
function parseRefGroup(inner: string): string[] | null {
  const parts = inner.split(/[,，、]/).map(normalizeRef);
  return parts.length > 0 && parts.every((p) => p !== null) ? (parts as string[]) : null;
}

/** 이 문장이 인용하는 유효한 번호(본문 등장 순서, 중복 없음). 메모 기반 문장은 빈 배열. */
export function sentenceCitedRefs(sentence: GroundedSentence): string[] {
  if (sentence.status === "memo") return [];
  const valid = new Set(sentence.sources.map((s) => s.ref));
  const out: string[] = [];
  for (const m of sentence.text.matchAll(/\[([^\]]*)\]/g)) {
    for (const ref of parseRefGroup(m[1]) ?? []) {
      if (valid.has(ref) && !out.includes(ref)) out.push(ref);
    }
  }
  // 본문에 표기 없이 refs 칸에만 있던 번호도 인용한다.
  for (const s of sentence.sources) if (!out.includes(s.ref)) out.push(s.ref);
  return out;
}

function tidy(text: string): string {
  return text
    .replace(/\s+([.,。，;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** 문장 하나의 [M1] 표기를 cite(번호 목록)로 바꾼다. */
export function convertSentence(sentence: GroundedSentence, cite: (refs: string[]) => string): string {
  if (sentence.status === "memo") return sentence.display;
  const valid = new Set(sentence.sources.map((s) => s.ref));
  const done = new Set<string>(); // 이 문장에서 이미 인용한 번호
  let placed = false;
  const replaced = sentence.text.replace(/\s*\[([^\]]*)\]/g, (whole, inner: string) => {
    const refs = parseRefGroup(inner);
    if (!refs) return whole; // [근거 확인 필요] 같은 다른 괄호는 그대로
    const known = refs.filter((r) => valid.has(r));
    if (known.length > 0) placed = true;
    // 없는 번호와, 같은 문장에서 이미 인용한 번호는 다시 쓰지 않는다.
    const ok = known.filter((r) => !done.has(r));
    if (ok.length === 0) return "";
    ok.forEach((r) => done.add(r));
    return ` ${cite(ok)}`;
  });
  if (!placed && valid.size > 0) {
    // 표기 없이 refs 칸에만 있던 경우: 문장 끝 마침표 앞에 넣는다.
    const citation = cite([...valid]);
    const m = /([.。!?]["”’」』)]*)$/.exec(replaced.trim());
    const body = m ? replaced.trim().slice(0, -m[1].length) : replaced.trim();
    return tidy(`${body} ${citation}${m ? m[1] : ""}`);
  }
  return tidy(replaced);
}

/** 결과에 인용 스타일을 적용한다. */
export function applyCitationStyle(result: GroundedDraftResult, styleId: CitationStyleId): CitedDraft {
  const style = CITATION_STYLES[styleId];
  const byRef = new Map(result.sources.map((s) => [s.ref, s]));
  const bodySentences = result.paragraphs.flatMap((p) => p.sentences);

  // 본문에서 처음 인용된 순서, 자료별 인용 문장 수
  const firstOrder: string[] = [];
  const count = new Map<string, number>();
  for (const sentence of bodySentences) {
    for (const ref of sentenceCitedRefs(sentence)) {
      if (!firstOrder.includes(ref)) firstOrder.push(ref);
      count.set(ref, (count.get(ref) ?? 0) + 1);
    }
  }
  const cited = firstOrder.map((ref) => byRef.get(ref)).filter((s): s is GroundedSource => !!s);
  const prepared = style.prepare(cited.map((s) => ({ key: s.materialId, source: s })));
  const refToKey = (ref: string) => byRef.get(ref)?.materialId;
  const cite = (refs: string[]) =>
    prepared.inText(refs.map(refToKey).filter((k): k is string => !!k));

  const paragraphs = result.paragraphs.map((p) => p.sentences.map((s) => convertSentence(s, cite)));

  const byKey = new Map(cited.map((s) => [s.materialId, s]));
  const references: ReferenceItem[] = prepared.order.map((key) => {
    const s = byKey.get(key)!;
    return {
      materialId: key,
      refs: [s.ref],
      label: prepared.referenceLabel(key),
      text: prepared.referenceText(key),
      kind: referenceKind(s.materialType),
      missing: missingFields(s),
      citationCount: count.get(s.ref) ?? 0,
    };
  });

  const memoLinked = new Set(
    bodySentences.filter((s) => s.status === "memo").flatMap((s) => s.sources.map((x) => x.ref))
  );
  const uncited = result.sources
    .filter((s) => !count.has(s.ref))
    .map((source) => ({
      source,
      reason: (memoLinked.has(source.ref) ? "memo-only" : "not-cited") as UncitedReason,
    }));

  const bodyText = paragraphs.map((sentences) => sentences.join(" ")).join("\n\n");
  const referencesText = references.map((r) => [r.label, r.text].filter(Boolean).join(" ")).join("\n");
  return {
    styleId,
    paragraphs,
    references,
    uncited,
    bodyText,
    referencesText,
    fullText: references.length > 0 ? `${bodyText}\n\n참고문헌\n${referencesText}` : bodyText,
  };
}
