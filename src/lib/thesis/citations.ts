import { normalizeRef } from "@/lib/ai/analysis/citations";
import {
  missingFields,
  referenceKind,
  type BibliographicSource,
  type ReferenceField,
  type ReferenceKind,
} from "@/lib/bibliography/references";
import { CITATION_STYLES, type CitationStyleId } from "@/lib/bibliography/styles";
import type { ThesisCitationRef, ThesisDocument, ThesisSection } from "@/lib/types";

// 논문 본문과 Library 자료의 인용 연결(STEP 10-8). 순수 함수만 둔다(화면과 서버가 함께 쓴다).
//
// 구조
// - 논문 전체에 번호표(citationRegistry: [{ref:"M1", materialId}])가 하나 있다. 같은 자료는 어느 절에서든 같은 번호다.
// - 절마다 '이 절에서 인용할 자료'(citedMaterialIds)를 고른다. 고르면 번호표에서 번호를 받는다(없으면 새 번호).
// - 실제 인용은 본문에 [M1] 표기가 있을 때만 센다. 고르기만 하고 본문에 표기가 없으면 참고문헌에 넣지 않는다.
// - 인용 정보가 없는 예전 논문은 그대로 읽고, 본문에 [M1] 같은 글자가 있어도 번호표에 없으면 인용으로 만들지 않는다.
// 본문 변환·참고문헌은 10-6의 인용 스타일(저자-연도, 번호)을 그대로 쓴다.

/** 화면·변환에 필요한 자료 정보(ResearchMaterial을 그대로 넘겨도 된다). */
export type ThesisMaterial = BibliographicSource & { id: string; projectId: string };

/** 본문 속 [M1], [M1, M2] 묶음을 찾는 식. 다른 괄호는 건드리지 않는다. */
const REF_GROUP = /\[([^\]\n]*)\]/g;

function parseRefGroup(inner: string): string[] | null {
  const parts = inner.split(/[,，、]/).map(normalizeRef);
  return parts.length > 0 && parts.every((p) => p !== null) ? (parts as string[]) : null;
}

/** 본문에 나온 근거 번호(등장 순서, 중복 없음). */
export function refsInBody(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(REF_GROUP)) {
    for (const ref of parseRefGroup(m[1]) ?? []) if (!out.includes(ref)) out.push(ref);
  }
  return out;
}

function cleanIds(value: unknown): string[] {
  const out: string[] = [];
  for (const v of Array.isArray(value) ? value : []) {
    if (typeof v === "string" && v.trim() && !out.includes(v.trim())) out.push(v.trim());
  }
  return out;
}

/** 번호표 정리: 번호 형식 맞추기, 같은 번호·같은 자료가 두 번 나오면 앞의 것만 남긴다. */
export function cleanRegistry(value: unknown): ThesisCitationRef[] {
  const out: ThesisCitationRef[] = [];
  for (const v of Array.isArray(value) ? value : []) {
    if (!v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    const ref = typeof r.ref === "string" ? normalizeRef(r.ref) : null;
    const materialId = typeof r.materialId === "string" ? r.materialId.trim() : "";
    if (!ref || !materialId) continue;
    if (out.some((x) => x.ref === ref || x.materialId === materialId)) continue;
    out.push({ ref, materialId });
  }
  return out;
}

/** 절의 인용 자료 목록(없으면 빈 배열). 예전 절도 안전하게 읽는다. */
export function sectionCitedIds(section: Pick<ThesisSection, "citedMaterialIds">): string[] {
  return cleanIds(section.citedMaterialIds);
}

/**
 * 자료에 번호를 준다. 이미 있으면 그 번호, 없으면 지금까지 쓴 가장 큰 번호 + 1.
 * avoid: 본문에 이미 적혀 있지만 연결되지 않은 번호. 예전 본문의 [M1] 글자가 새 자료에 저절로
 * 연결되지 않도록 이 번호들은 건너뛴다. 새 번호표를 돌려준다.
 */
export function assignRef(
  registry: ThesisCitationRef[],
  materialId: string,
  avoid: readonly string[] = []
): { registry: ThesisCitationRef[]; ref: string } {
  const found = registry.find((r) => r.materialId === materialId);
  if (found) return { registry, ref: found.ref };
  let n = registry.reduce((max, r) => Math.max(max, Number(r.ref.slice(1)) || 0), 0) + 1;
  while (avoid.includes(`M${n}`)) n++;
  const ref = `M${n}`;
  return { registry: [...registry, { ref, materialId }], ref };
}

/** 본문에 적혀 있지만 번호표에 없는 번호(새 번호를 줄 때 피해야 하는 번호). */
export function unlinkedRefsInBodies(
  sections: Pick<ThesisSection, "body">[],
  registry: ThesisCitationRef[]
): string[] {
  const known = new Set(registry.map((r) => r.ref));
  return [...new Set(sections.flatMap((s) => refsInBody(s.body)))].filter((r) => !known.has(r));
}

/**
 * 저장 직전 정리. 절의 인용 자료는 번호표에 있는 것만 남기고(번호표에 없으면 번호를 새로 준다),
 * 어느 절에서도 고르지 않았고 어느 본문에도 쓰이지 않는 번호는 지운다(본문 표기가 남아 있으면 지우지 않음).
 * 인용 정보가 하나도 없으면 필드를 만들지 않아 예전 형식 그대로 저장된다.
 */
export function finalizeCitations(
  sections: ThesisSection[],
  registryRaw: unknown
): { sections: ThesisSection[]; citationRegistry?: ThesisCitationRef[] } {
  let registry = cleanRegistry(registryRaw);
  const avoid = unlinkedRefsInBodies(sections, registry);
  const cleaned = sections.map((section) => {
    const ids = sectionCitedIds(section);
    for (const id of ids) registry = assignRef(registry, id, avoid).registry;
    const rest: ThesisSection = { id: section.id, type: section.type, heading: section.heading, body: section.body };
    return ids.length > 0 ? { ...rest, citedMaterialIds: ids } : rest;
  });
  const selected = new Set(cleaned.flatMap((s) => s.citedMaterialIds ?? []));
  const used = new Set(cleaned.flatMap((s) => refsInBody(s.body)));
  registry = registry.filter((r) => selected.has(r.materialId) || used.has(r.ref));
  return registry.length > 0 ? { sections: cleaned, citationRegistry: registry } : { sections: cleaned };
}

// ── 논문 전체 인용·참고문헌 ─────────────────────────────────

export interface ThesisReferenceItem {
  materialId: string;
  ref: string; // M번호
  label: string; // 번호 방식의 [1], 저자-연도 방식은 ""
  text: string; // 참고문헌 한 항목
  kind: ReferenceKind;
  missing: ReferenceField[]; // 비어 있는 필수 항목(서지정보 불완전)
  sectionIndexes: number[]; // 인용한 절(0부터)
  citationCount: number; // 인용 표기 횟수
}

export interface ThesisSectionCitations {
  sectionId: string;
  convertedBody: string; // [M1] → 인용 스타일로 바꾼 본문(미리보기·복사용, 저장 본문은 그대로)
  citedRefs: string[]; // 본문에 표기됐고 연결된 번호
  unlinkedRefs: string[]; // 본문에 있지만 번호표에 없는 번호(인용으로 세지 않음)
  missingMaterialRefs: string[]; // 번호표에는 있지만 자료가 Library에 없는 번호(삭제된 자료)
  notInSelectionRefs: string[]; // 본문에 표기됐지만 이 절의 인용 자료로 고르지 않은 번호(알림만)
  selectedNotCited: string[]; // 이 절에서 골랐지만 본문에 표기가 없는 자료 id
}

export interface ThesisCitationReport {
  styleId: CitationStyleId;
  sections: ThesisSectionCitations[];
  references: ThesisReferenceItem[];
  /** 어느 절에서 골랐지만 본문 어디에도 표기되지 않아 참고문헌에서 뺀 자료 */
  selectedButUncited: string[];
  hasCitationData: boolean; // 번호표가 있는지(없으면 인용 정보가 없는 예전 논문)
}

/**
 * 논문 전체에 인용 스타일을 적용한다. 번호 방식의 번호는 논문 처음부터 처음 인용된 순서로 매긴다.
 * 같은 자료는 여러 절에서 인용해도 참고문헌에 한 번만 넣는다. 원래 본문은 바꾸지 않는다.
 */
export function buildThesisCitations(
  thesis: Pick<ThesisDocument, "sections" | "citationRegistry">,
  materials: ReadonlyMap<string, ThesisMaterial>,
  styleId: CitationStyleId
): ThesisCitationReport {
  const registry = cleanRegistry(thesis.citationRegistry);
  const byRef = new Map(registry.map((r) => [r.ref, r.materialId]));

  // 1) 논문 순서대로 실제 인용(본문 표기 + 번호표 + Library에 있는 자료)을 모은다.
  const firstOrder: string[] = [];
  const count = new Map<string, number>();
  const sectionsOf = new Map<string, number[]>();
  thesis.sections.forEach((section, index) => {
    for (const m of section.body.matchAll(REF_GROUP)) {
      for (const ref of parseRefGroup(m[1]) ?? []) {
        const id = byRef.get(ref);
        if (!id || !materials.has(id)) continue;
        if (!firstOrder.includes(id)) firstOrder.push(id);
        count.set(id, (count.get(id) ?? 0) + 1);
        const list = sectionsOf.get(id) ?? [];
        if (!list.includes(index)) sectionsOf.set(id, [...list, index]);
      }
    }
  });

  const prepared = CITATION_STYLES[styleId].prepare(
    firstOrder.map((id) => ({ key: id, source: materials.get(id)! }))
  );

  // 2) 절마다 본문 변환과 알림
  const sections: ThesisSectionCitations[] = thesis.sections.map((section) => {
    const selected = sectionCitedIds(section);
    const unlinked = new Set<string>();
    const missing = new Set<string>();
    const cited: string[] = [];
    const convertedBody = section.body.replace(REF_GROUP, (whole, inner: string) => {
      const refs = parseRefGroup(inner);
      if (!refs) return whole;
      const keys: string[] = [];
      for (const ref of refs) {
        const id = byRef.get(ref);
        if (!id) unlinked.add(ref);
        else if (!materials.has(id)) missing.add(ref);
        else {
          if (!keys.includes(id)) keys.push(id);
          if (!cited.includes(ref)) cited.push(ref);
        }
      }
      // 연결되지 않은 번호가 섞여 있으면 원래 표기를 그대로 두어 사용자가 고칠 수 있게 한다.
      return keys.length > 0 && keys.length === refs.length ? prepared.inText(keys) : whole;
    });
    const citedIds = new Set(cited.map((r) => byRef.get(r)!));
    return {
      sectionId: section.id,
      convertedBody,
      citedRefs: cited,
      unlinkedRefs: [...unlinked],
      missingMaterialRefs: [...missing],
      notInSelectionRefs: cited.filter((r) => !selected.includes(byRef.get(r)!)),
      selectedNotCited: selected.filter((id) => !citedIds.has(id)),
    };
  });

  const refOf = new Map(registry.map((r) => [r.materialId, r.ref]));
  const references: ThesisReferenceItem[] = prepared.order.map((id) => {
    const m = materials.get(id)!;
    return {
      materialId: id,
      ref: refOf.get(id) ?? "",
      label: prepared.referenceLabel(id),
      text: prepared.referenceText(id),
      kind: referenceKind(m.materialType),
      missing: missingFields(m),
      sectionIndexes: sectionsOf.get(id) ?? [],
      citationCount: count.get(id) ?? 0,
    };
  });

  const citedSet = new Set(firstOrder);
  const selectedButUncited: string[] = [];
  for (const section of thesis.sections) {
    for (const id of sectionCitedIds(section)) {
      if (!citedSet.has(id) && !selectedButUncited.includes(id)) selectedButUncited.push(id);
    }
  }

  return { styleId, sections, references, selectedButUncited, hasCitationData: registry.length > 0 };
}

/** 본문(인용 변환)과 참고문헌을 함께 복사할 글. */
export function thesisCitationText(
  thesis: Pick<ThesisDocument, "sections">,
  report: ThesisCitationReport
): string {
  const body = thesis.sections
    .map((s, i) => `${s.heading.trim() || "(제목 없음)"}\n\n${report.sections[i].convertedBody.trim()}`)
    .join("\n\n");
  const refs = report.references.map((r) => [r.label, r.text].filter(Boolean).join(" ")).join("\n");
  return refs ? `${body}\n\n참고문헌\n${refs}` : body;
}
