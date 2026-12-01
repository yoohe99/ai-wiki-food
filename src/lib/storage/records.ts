// 저장소 공통: 새 레코드·수정 레코드를 만드는 규칙.
// LocalJsonStore(src/lib/storage/localJsonStore.ts)의 규칙과 한 글자도 다르지 않게 옮겨 두었다.
// (LocalJsonStore는 이번 단계에서 고치지 않으므로 같은 규칙을 이 파일에 따로 둔다.
//  두 저장소가 같은 결과를 내는지는 시험(test-supabase-store-write)이 실제로 비교한다.)
import { randomUUID } from "node:crypto";
import { AI_ANALYSIS_SCHEMA_VERSION, cleanIdList, defaultAnalysisTitle } from "@/lib/ai/analysis/schema";
import {
  parseMaterialLanguage,
  parseMaterialRelevance,
  parseMaterialStatus,
  parseMaterialType,
} from "@/lib/materials";
import {
  BIBLIO_FIELDS,
  type AiAnalysis,
  type AiAnalysisUpdate,
  type BiblioField,
  type NewAiAnalysisInput,
  type NewProvisioningLogEntryInput,
  type NewResearchMaterialInput,
  type NewResearchProjectInput,
  type ProvisioningLogEntry,
  type ResearchMaterial,
  type ResearchProject,
  type ThesisDocument,
  type ThesisDocumentInput,
} from "@/lib/types";

// 자료 입력값을 저장 형태로 바꾼다. 선택지 항목은 검증 함수로 걸러 잘못된 값이 들어가지 않게 한다.
function buildMaterialFields(input: NewResearchMaterialInput) {
  return {
    title: input.title.trim(),
    authors: input.authors.trim(),
    year: input.year.trim(),
    keywords: input.keywords.trim(),
    abstract: input.abstract.trim(),
    memo: input.memo.trim(),
    materialType: parseMaterialType(input.materialType),
    language: parseMaterialLanguage(input.language),
    source: (input.source ?? "").trim(),
    url: (input.url ?? "").trim(),
    tags: (input.tags ?? "").trim(),
    relevance: parseMaterialRelevance(input.relevance),
    status: parseMaterialStatus(input.status),
    excerpt: (input.excerpt ?? "").trim(),
    chapterSection: (input.chapterSection ?? "").trim(),
    // 상세 서지정보: 입력에 있는 항목만 바꾼다(모르는 호출이 자료를 고쳐도 기존 서지정보가 지워지지 않게).
    ...(Object.fromEntries(
      BIBLIO_FIELDS.filter((field) => input[field] !== undefined).map((field) => [field, (input[field] ?? "").trim()])
    ) as Partial<Record<BiblioField, string>>),
  };
}

const EMPTY_BIBLIO = Object.fromEntries(BIBLIO_FIELDS.map((field) => [field, ""])) as Record<BiblioField, string>;

export function newProject(input: NewResearchProjectInput): ResearchProject {
  return {
    id: randomUUID(),
    name: input.name.trim(),
    topic: input.topic.trim(),
    description: input.description.trim(),
    createdAt: new Date().toISOString(),
  };
}

/** id·생성일 등 기존 값은 유지하고 입력 항목만 바꾼다. */
export function updatedProject(current: ResearchProject, input: NewResearchProjectInput): ResearchProject {
  return {
    ...current,
    name: input.name.trim(),
    topic: input.topic.trim(),
    description: input.description.trim(),
    updatedAt: new Date().toISOString(),
  };
}

export function newMaterial(projectId: string, input: NewResearchMaterialInput, createdAt = new Date()): ResearchMaterial {
  return {
    id: randomUUID(),
    projectId,
    createdAt: createdAt.toISOString(),
    ...EMPTY_BIBLIO,
    ...buildMaterialFields(input),
  };
}

/** 여러 건 등록: 등록일을 입력 순서대로 1ms씩 차이를 두어 목록 정렬이 흔들리지 않게 한다. */
export function newMaterials(projectId: string, inputs: NewResearchMaterialInput[]): ResearchMaterial[] {
  const base = Date.now();
  return inputs.map((input, index) => newMaterial(projectId, input, new Date(base + index)));
}

/** 같은 자료를 바꾼다. id·프로젝트·등록일은 유지. */
export function updatedMaterial(current: ResearchMaterial, input: NewResearchMaterialInput): ResearchMaterial {
  return {
    ...current,
    ...buildMaterialFields(input),
    updatedAt: new Date().toISOString(),
  };
}

export function newProvisioningLogEntry(entry: NewProvisioningLogEntryInput): ProvisioningLogEntry {
  return { id: randomUUID(), ...entry };
}

export function savedThesis(input: ThesisDocumentInput): ThesisDocument {
  return { ...input, updatedAt: new Date().toISOString() };
}

export function newAiAnalysis(input: NewAiAnalysisInput): AiAnalysis {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    schemaVersion: AI_ANALYSIS_SCHEMA_VERSION,
    kind: input.kind,
    title: input.title?.trim() || defaultAnalysisTitle(input.kind, now),
    request: input.request.trim(),
    projectId: input.projectId?.trim() || null,
    materialIds: cleanIdList(input.materialIds),
    status: input.status ?? (input.result ? "completed" : "pending"),
    result: input.result ?? null,
    evidence: input.evidence ?? [],
    excludedMaterialIds: cleanIdList(input.excludedMaterialIds),
    ...(input.errorMessage !== undefined && { errorMessage: input.errorMessage }),
    ...(input.model !== undefined && { model: input.model }),
    createdAt: now,
    updatedAt: now,
  };
}

/** 값이 undefined인 항목은 "바꾸지 않음". id·종류·생성일은 바꿀 수 없다. */
export function updatedAiAnalysis(current: AiAnalysis, patch: AiAnalysisUpdate): AiAnalysis {
  const changes = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined)
  ) as AiAnalysisUpdate;
  return {
    ...current,
    ...changes,
    ...(changes.title !== undefined && { title: changes.title.trim() || current.title }),
    ...(changes.excludedMaterialIds !== undefined && {
      excludedMaterialIds: cleanIdList(changes.excludedMaterialIds),
    }),
    id: current.id,
    kind: current.kind,
    schemaVersion: AI_ANALYSIS_SCHEMA_VERSION,
    createdAt: current.createdAt,
    updatedAt: new Date().toISOString(),
  };
}
