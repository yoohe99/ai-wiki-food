import { normalizeRef, verifyClaim, verifyClaims, type AiClaim } from "@/lib/ai/analysis/citations";
import {
  buildEvidencePack,
  type EvidencePack,
  type ExclusionReason,
} from "@/lib/ai/analysis/evidence";
import { getAnalysis, saveAnalysis } from "@/lib/ai/analysis/history";
import {
  buildMaterialComparePrompt,
  buildMaterialSummaryPrompt,
  COMPARE_ASPECT_KEYS,
  COMPARE_ASPECTS,
  COMPARE_INSUFFICIENT_TEXT,
  COMPARE_MAX_MATERIALS,
  COMPARE_MIN_MATERIALS,
  COMPARE_SECTION_KEYS,
  COMPARE_SECTIONS,
  COMPARE_STUDY_ROW_KEYS,
  COMPARE_STUDY_ROWS,
  type CompareAspectKey,
  type CompareSectionKey,
  type CompareStudyRowKey,
  buildTrendPrompt,
  TREND_INSUFFICIENT_TEXT,
  TREND_PERIOD_ROW_KEYS,
  TREND_PERIOD_ROWS,
  TREND_SECTION_KEYS,
  TREND_SECTIONS,
  type TrendPeriodRowKey,
  type TrendSectionKey,
  buildGapPrompt,
  GAP_FEW_MATERIALS,
  GAP_INFERENCE_LABELS,
  GAP_INSUFFICIENT_TEXT,
  GAP_MIN_ANALYZED,
  GAP_SCOPE_PHRASE,
  GAP_SECTION_KEYS,
  GAP_SECTION_NATURE,
  GAP_SECTIONS,
  type GapInferenceLabel,
  type GapSectionKey,
  buildResearchQuestionPrompt,
  RQ_FEW_MATERIALS,
  RQ_FIELD_NATURE,
  RQ_INSUFFICIENT_TEXT,
  RQ_MAX_DIRECTIONS,
  RQ_MAX_QUESTIONS,
  RQ_MIN_ANALYZED,
  RQ_MIN_DIRECTIONS,
  RQ_MIN_QUESTIONS,
  RQ_QUESTION_FIELD_KEYS,
  RQ_QUESTION_FIELDS,
  RQ_SECTION_KEYS,
  RQ_SECTIONS,
  type RqQuestionFieldKey,
  type RqSectionKey,
  buildResearchQaPrompt,
  NOT_FOUND_TEXT,
  QA_INSUFFICIENT_TEXT,
  QA_MAX_MATERIALS,
  QA_QUESTION_MAX,
  QA_QUESTION_MIN,
  QA_SECTION_KEYS,
  QA_SECTIONS,
  type QaSectionKey,
  SUMMARY_SECTION_KEYS,
  SUMMARY_SECTIONS,
  type SummarySectionKey,
} from "@/lib/ai/analysis/prompts";
import {
  buildTrendPeriods,
  countKeywords,
  TREND_MIN_ANALYZED,
  trendLimitations,
  yearDistribution,
  yearNumber,
  type KeywordCount,
  type TrendPeriod,
  type TrendYearDistribution,
} from "@/lib/ai/analysis/trendStats";
import {
  callGemini,
  DEFAULT_GEMINI_MODEL,
  type GeminiRequestConfig,
} from "@/lib/ai/geminiClient";
import { MATERIAL_TYPE_LABEL, parseMaterialType } from "@/lib/materials";
import { getStore } from "@/lib/storage";
import type {
  AiAnalysis,
  AiAnalysisEvidenceRef,
  AiAnalysisResult,
  ResearchMaterial,
} from "@/lib/types";

// AI 분석 실행(서버 전용). 근거 묶음 → Gemini 호출 → JSON 해석 → 근거 검증 → 기록 저장.
// 실제 호출은 geminiClient.ts의 callGemini가 하며, API 키는 그 안에서만 쓰인다.

/**
 * AI 분석 전용 Gemini 설정. 글쓰기 설정(geminiProvider.ts의 WRITING_CONFIG)과 별개다.
 * 7개 항목 JSON이라 글쓰기보다 응답이 길고, 사실 위주로 답하도록 temperature를 낮춘다.
 */
export const ANALYSIS_CONFIG: GeminiRequestConfig = {
  model: DEFAULT_GEMINI_MODEL,
  maxOutputTokens: 4096,
  timeoutMs: 60_000,
  temperature: 0.2,
  responseMimeType: "application/json",
};

// 초록+발췌가 이보다 짧으면 분석할 내용이 부족하다고 보고 AI를 부르지 않는다.
export const MIN_CONTENT_CHARS = 20;

/** 결과의 data에 넣는 형식 이름. 화면은 이 값을 보고 항목별로 나눠 보여 준다. */
export const SUMMARY_RESULT_FORMAT = "material-summary/v1";

export interface SummaryResultData {
  format: typeof SUMMARY_RESULT_FORMAT;
  // 항목별로 result.claims의 몇 번째 주장들이 속하는지(순서 유지)
  sections: Record<SummarySectionKey, number[]>;
}

export type AnalysisRunResult =
  | { ok: true; analysis: AiAnalysis }
  | {
      ok: false;
      // precondition: AI를 부르기 전에 멈춤(기록 저장 안 함) / failed: 호출·해석 실패(실패 기록 저장)
      stage: "precondition" | "failed";
      message: string;
      analysisId?: string;
    };

function contentLength(material: ResearchMaterial): number {
  return Array.from(`${material.abstract ?? ""}${material.excerpt ?? ""}`.replace(/\s+/g, ""))
    .length;
}

/** 분석에 쓸 내용(초록·발췌)이 충분한지. 사용자 메모만으로는 자료의 내용을 분석할 수 없다. */
export function hasAnalyzableContent(material: ResearchMaterial): boolean {
  return contentLength(material) >= MIN_CONTENT_CHARS;
}

// ── AI 응답(JSON) 해석 ─────────────────────────────────────────

export type ParsedSummary =
  | {
      ok: true;
      sections: Record<SummarySectionKey, AiClaim[]>;
      insufficientEvidence: string[];
    }
  | { ok: false; message: string };

const INVALID_FORMAT_MESSAGE =
  "AI 응답을 해석하지 못했습니다(형식 오류). 잠시 후 다시 시도하세요.";

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((x): x is string => typeof x === "string" && x.trim() !== "")
    : [];
}

function toClaim(value: unknown): AiClaim | null {
  if (typeof value === "string") {
    return value.trim() ? { text: value.trim() } : null;
  }
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const text = typeof v.text === "string" ? v.text.trim() : "";
  if (!text) return null;
  const quotes = Array.isArray(v.quotes)
    ? v.quotes
        .filter((q): q is Record<string, unknown> => !!q && typeof q === "object")
        .filter((q) => typeof q.ref === "string" && typeof q.quote === "string" && q.quote.trim())
        .map((q) => ({ ref: q.ref as string, quote: (q.quote as string).trim() }))
    : [];
  return { text, refs: stringList(v.refs), quotes };
}

/**
 * Gemini가 돌려준 글을 개별 자료 요약 JSON으로 해석한다. 예외를 던지지 않는다.
 * 코드 블록(```json)으로 감싸 와도 받아들이고, 빠진 항목은 "자료에서 확인할 수 없음"으로 채운다.
 * 7개 항목이 모두 비어 있으면 쓸 수 없는 응답으로 본다.
 */
export function parseSummaryResponse(text: string): ParsedSummary {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  const root = data as Record<string, unknown>;
  const rawSections =
    root.sections && typeof root.sections === "object" ? (root.sections as Record<string, unknown>) : null;
  if (!rawSections) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }

  let found = 0;
  const sections = {} as Record<SummarySectionKey, AiClaim[]>;
  for (const key of SUMMARY_SECTION_KEYS) {
    const raw = rawSections[key];
    const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw])
      .map(toClaim)
      .filter((c): c is AiClaim => c !== null);
    if (list.length > 0) found++;
    sections[key] = list.length > 0 ? list : [{ text: NOT_FOUND_TEXT, refs: [], quotes: [] }];
  }
  if (found === 0) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  return { ok: true, sections, insufficientEvidence: stringList(root.insufficientEvidence) };
}

// ── 결과 만들기 ───────────────────────────────────────────────

function evidenceRefs(pack: EvidencePack): AiAnalysisEvidenceRef[] {
  // 제목·저자는 AI 응답이 아니라 근거 묶음(원본 자료)에서 가져온다.
  return pack.items.map((item) => ({
    ref: item.ref,
    materialId: item.materialId,
    title: item.title,
    authors: item.authors,
    year: item.year,
    truncated: item.abstract.truncated || item.excerpt.truncated || item.memo.truncated,
  }));
}

/** 해석된 응답을 근거 검증까지 마친 저장용 결과로 만든다. */
export function buildSummaryResult(
  pack: EvidencePack,
  parsed: Extract<ParsedSummary, { ok: true }>
): AiAnalysisResult {
  const claims: AiAnalysisResult["claims"] = [];
  const sections = {} as Record<SummarySectionKey, number[]>;
  for (const key of SUMMARY_SECTION_KEYS) {
    sections[key] = verifyClaims(pack, parsed.sections[key]).map(
      (claim) => claims.push(claim) - 1
    );
  }
  const topic = sections.topic.map((i) => claims[i].text).filter((t) => t !== NOT_FOUND_TEXT);
  const data: SummaryResultData = { format: SUMMARY_RESULT_FORMAT, sections };
  return {
    summary: topic.join(" ") || NOT_FOUND_TEXT,
    claims,
    insufficientEvidence: parsed.insufficientEvidence,
    data: data as unknown as Record<string, unknown>,
  };
}

/** 저장된 결과가 개별 자료 요약 형식이면 항목별 주장으로 나눠 돌려준다(아니면 null). */
export function readSummarySections(
  result: AiAnalysisResult | null
): { key: SummarySectionKey; label: string; claims: AiAnalysisResult["claims"] }[] | null {
  const data = result?.data as Partial<SummaryResultData> | undefined;
  if (!result || data?.format !== SUMMARY_RESULT_FORMAT || !data.sections) return null;
  return SUMMARY_SECTION_KEYS.map((key) => ({
    key,
    label: SUMMARY_SECTIONS[key],
    claims: (data.sections?.[key] ?? [])
      .map((i) => result.claims[i])
      .filter((c): c is AiAnalysisResult["claims"][number] => !!c),
  }));
}

// ── 실행 ──────────────────────────────────────────────────────

/**
 * ① 개별 자료 요약을 실행한다. 예외를 던지지 않는다.
 * - 자료가 없거나 초록·발췌가 부족하거나 AI 키가 없으면: AI를 부르지 않고(또는 외부 요청 없이) 안내만 돌려준다.
 * - 호출 오류·시간 초과·형식 오류: 실패 기록(status: failed)을 남기고 돌려준다.
 * - 성공: 근거 검증까지 마친 결과를 완료 기록으로 저장한다.
 */
export async function runMaterialSummary(materialId: unknown): Promise<AnalysisRunResult> {
  if (typeof materialId !== "string" || !materialId.trim()) {
    return { ok: false, stage: "precondition", message: "분석할 자료를 선택하세요." };
  }
  const material = await getStore().getMaterial(materialId.trim());
  if (!material) {
    return { ok: false, stage: "precondition", message: "선택한 자료를 찾을 수 없습니다." };
  }
  if (!hasAnalyzableContent(material)) {
    return {
      ok: false,
      stage: "precondition",
      message:
        "이 자료에는 분석할 초록이나 본문 발췌가 부족합니다. 자료 수정 화면에서 초록 또는 본문 발췌를 입력한 뒤 다시 시도하세요.",
    };
  }

  const pack = buildEvidencePack([material]);
  if (pack.isEmpty) {
    return { ok: false, stage: "precondition", message: "분석할 자료를 준비하지 못했습니다." };
  }

  const base = {
    kind: "summary" as const,
    title: `「${material.title}」 요약`,
    request: "개별 자료 요약",
    projectId: material.projectId,
    materialIds: [material.id],
    evidence: evidenceRefs(pack),
    excludedMaterialIds: pack.excluded.map((x) => x.materialId),
    model: ANALYSIS_CONFIG.model,
  };

  const call = await callGemini(buildMaterialSummaryPrompt(pack), ANALYSIS_CONFIG);
  if (!call.ok) {
    if (call.error === "not-configured") {
      return {
        ok: false,
        stage: "precondition",
        message:
          "AI 분석 기능이 연결되어 있지 않습니다. 서버에 GEMINI_API_KEY 환경변수를 설정하면 사용할 수 있습니다.",
      };
    }
    return saveFailure(base, call.message);
  }

  const parsed = parseSummaryResponse(call.text);
  if (!parsed.ok) {
    return saveFailure(base, parsed.message);
  }

  const saved = await saveAnalysis({
    ...base,
    status: "completed",
    result: buildSummaryResult(pack, parsed),
  });
  return saved.ok
    ? { ok: true, analysis: saved.analysis }
    : { ok: false, stage: "failed", message: saved.message };
}

async function saveFailure(
  base: Parameters<typeof saveAnalysis>[0],
  message: string
): Promise<AnalysisRunResult> {
  const saved = await saveAnalysis({ ...base, status: "failed", errorMessage: message });
  return {
    ok: false,
    stage: "failed",
    message,
    analysisId: saved.ok ? saved.analysis.id : undefined,
  };
}

// ── ⑥ 연구 Q&A ─────────────────────────────────────────────────

/** Q&A 결과의 data에 넣는 형식 이름. 개별 자료 요약(material-summary/v1)과 구분된다. */
export const QA_RESULT_FORMAT = "research-qa/v1";

/**
 * answered: 근거 있는 답변 / insufficient: AI가 "답변하기 어렵다"고 판단 /
 * ungrounded: AI는 답했지만 핵심 답변에 유효한 근거 번호가 하나도 없어 앱이 근거 부족으로 처리
 */
export type QaVerdict = "answered" | "insufficient" | "ungrounded";

export interface QaResultData {
  format: typeof QA_RESULT_FORMAT;
  question: string;
  verdict: QaVerdict;
  sections: Record<QaSectionKey, number[]>;
}

export type ParsedQa =
  | {
      ok: true;
      answerable: boolean;
      sections: Record<QaSectionKey, AiClaim[]>;
      insufficientEvidence: string[];
    }
  | { ok: false; message: string };

function claimList(value: unknown): AiClaim[] {
  return (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])
    .map(toClaim)
    .filter((c): c is AiClaim => c !== null);
}

/**
 * Gemini가 돌려준 글을 Q&A JSON으로 해석한다. 예외를 던지지 않는다.
 * answerable이 false이거나 답변 문구가 "등록된 자료만으로는 답변하기 어렵습니다"면
 * 다른 내용은 버리고 그 문구만 남긴다(근거 없는 추측을 저장하지 않음).
 */
export function parseQaResponse(text: string): ParsedQa {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  const root = data as Record<string, unknown>;
  const answer = claimList(root.answer);
  const insufficientEvidence = stringList(root.insufficientEvidence);
  const saysInsufficient =
    root.answerable === false ||
    answer.some((c) => c.text.replace(/[.。\s]/g, "") === QA_INSUFFICIENT_TEXT.replace(/\s/g, ""));

  if (saysInsufficient) {
    return {
      ok: true,
      answerable: false,
      sections: {
        answer: [{ text: QA_INSUFFICIENT_TEXT, refs: [], quotes: [] }],
        explanation: [],
        comparison: [],
      },
      insufficientEvidence,
    };
  }
  if (answer.length === 0) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  return {
    ok: true,
    answerable: true,
    sections: {
      answer,
      explanation: claimList(root.explanation),
      comparison: claimList(root.comparison),
    },
    insufficientEvidence,
  };
}

/** 해석된 Q&A 응답을 근거 검증까지 마친 저장용 결과로 만든다. */
export function buildQaResult(
  pack: EvidencePack,
  question: string,
  parsed: Extract<ParsedQa, { ok: true }>
): AiAnalysisResult {
  const claims: AiAnalysisResult["claims"] = [];
  const sections = {} as Record<QaSectionKey, number[]>;
  for (const key of QA_SECTION_KEYS) {
    sections[key] = verifyClaims(pack, parsed.sections[key]).map(
      (claim) => claims.push(claim) - 1
    );
  }

  let verdict: QaVerdict = parsed.answerable ? "answered" : "insufficient";
  const insufficientEvidence = [...parsed.insufficientEvidence];
  // 핵심 답변에 실제로 넘긴 자료 번호가 하나도 없으면, AI가 답했더라도 근거 없는 답으로 본다.
  const grounded = sections.answer.some((i) => claims[i].sources.length > 0);
  if (verdict === "answered" && !grounded) {
    verdict = "ungrounded";
    insufficientEvidence.unshift(
      `핵심 답변에 확인 가능한 근거 자료 번호가 없어 ${QA_INSUFFICIENT_TEXT}.`
    );
  }

  const data: QaResultData = { format: QA_RESULT_FORMAT, question, verdict, sections };
  return {
    summary:
      verdict === "answered"
        ? sections.answer.map((i) => claims[i].text).join(" ")
        : QA_INSUFFICIENT_TEXT,
    claims,
    insufficientEvidence,
    data: data as unknown as Record<string, unknown>,
  };
}

/** 저장된 결과가 Q&A 형식이면 질문·판정·항목별 주장을 돌려준다(아니면 null). */
export function readQaResult(result: AiAnalysisResult | null): {
  question: string;
  verdict: QaVerdict;
  sections: { key: QaSectionKey; label: string; claims: AiAnalysisResult["claims"] }[];
} | null {
  const data = result?.data as Partial<QaResultData> | undefined;
  if (!result || data?.format !== QA_RESULT_FORMAT || !data.sections) return null;
  return {
    question: typeof data.question === "string" ? data.question : "",
    verdict: data.verdict ?? "answered",
    sections: QA_SECTION_KEYS.map((key) => ({
      key,
      label: QA_SECTIONS[key],
      claims: (data.sections?.[key] ?? [])
        .map((i) => result.claims[i])
        .filter((c): c is AiAnalysisResult["claims"][number] => !!c),
    })),
  };
}

export interface ResearchQaRequest {
  question: unknown;
  materialIds: unknown;
  projectId?: unknown;
}

/**
 * ⑥ 연구 Q&A를 실행한다. 예외를 던지지 않는다.
 * - 질문이 비었거나 너무 짧거나 길 때, 자료를 고르지 않았거나 10건을 넘을 때, 고른 자료를 찾을 수 없을 때,
 *   분석할 내용(초록·발췌)이 있는 자료가 하나도 없을 때, AI 키가 없을 때: AI를 부르지 않고(외부 요청 없이) 안내만 한다.
 * - 호출 오류·시간 초과·형식 오류: 실패 기록(qa, failed)을 남긴다.
 * - 성공: 근거 검증까지 마친 답변을 완료 기록으로 저장한다(근거 부족 판정도 완료로 저장).
 */
export async function runResearchQa(request: ResearchQaRequest): Promise<AnalysisRunResult> {
  const question = typeof request.question === "string" ? request.question.trim() : "";
  if (Array.from(question).length < QA_QUESTION_MIN) {
    return { ok: false, stage: "precondition", message: "질문을 입력하세요." };
  }
  if (Array.from(question).length > QA_QUESTION_MAX) {
    return {
      ok: false,
      stage: "precondition",
      message: `질문은 ${QA_QUESTION_MAX}자 이하로 입력하세요.`,
    };
  }

  const ids: string[] = [];
  for (const id of Array.isArray(request.materialIds) ? request.materialIds : []) {
    if (typeof id === "string" && id.trim() && !ids.includes(id.trim())) ids.push(id.trim());
  }
  if (ids.length === 0) {
    return { ok: false, stage: "precondition", message: "근거로 쓸 연구 자료를 1건 이상 선택하세요." };
  }
  if (ids.length > QA_MAX_MATERIALS) {
    return {
      ok: false,
      stage: "precondition",
      message: `자료는 최대 ${QA_MAX_MATERIALS}건까지 선택할 수 있습니다. (현재 ${ids.length}건)`,
    };
  }

  const store = getStore();
  const materials: ResearchMaterial[] = [];
  for (const id of ids) {
    const material = await store.getMaterial(id);
    if (!material) {
      return {
        ok: false,
        stage: "precondition",
        message: "선택한 자료 중 찾을 수 없는 자료가 있습니다. 화면을 새로고침한 뒤 다시 선택하세요.",
      };
    }
    materials.push(material);
  }
  if (!materials.some(hasAnalyzableContent)) {
    return {
      ok: false,
      stage: "precondition",
      message:
        "선택한 자료에 근거로 쓸 초록이나 본문 발췌가 없습니다. 초록 또는 본문 발췌가 있는 자료를 함께 선택하세요.",
    };
  }

  const pack = buildEvidencePack(materials);
  if (pack.isEmpty) {
    return { ok: false, stage: "precondition", message: "분석할 자료를 준비하지 못했습니다." };
  }

  // 프로젝트: 요청한 프로젝트가 모든 자료와 일치하거나, 자료가 모두 한 프로젝트면 그 프로젝트.
  const projectIds = [...new Set(materials.map((m) => m.projectId))];
  const requestedProject = typeof request.projectId === "string" ? request.projectId.trim() : "";
  const projectId =
    projectIds.length === 1 && (!requestedProject || requestedProject === projectIds[0])
      ? projectIds[0]
      : null;

  const shortQuestion = Array.from(question).slice(0, 40).join("");
  const base = {
    kind: "qa" as const,
    title: `Q&A: ${shortQuestion}${Array.from(question).length > 40 ? "…" : ""}`,
    request: question,
    projectId,
    materialIds: ids,
    evidence: evidenceRefs(pack),
    excludedMaterialIds: pack.excluded.map((x) => x.materialId),
    model: ANALYSIS_CONFIG.model,
  };

  const call = await callGemini(buildResearchQaPrompt(pack, question), ANALYSIS_CONFIG);
  if (!call.ok) {
    if (call.error === "not-configured") {
      return {
        ok: false,
        stage: "precondition",
        message:
          "AI 분석 기능이 연결되어 있지 않습니다. 서버에 GEMINI_API_KEY 환경변수를 설정하면 사용할 수 있습니다.",
      };
    }
    return saveFailure(base, call.message);
  }

  const parsed = parseQaResponse(call.text);
  if (!parsed.ok) {
    return saveFailure(base, parsed.message);
  }

  const saved = await saveAnalysis({
    ...base,
    status: "completed",
    result: buildQaResult(pack, question, parsed),
  });
  return saved.ok
    ? { ok: true, analysis: saved.analysis }
    : { ok: false, stage: "failed", message: saved.message };
}

// ── ② 자료 비교 ────────────────────────────────────────────────

/** 자료 비교 결과의 data에 넣는 형식 이름. 요약(material-summary/v1)·Q&A(research-qa/v1)와 구분된다. */
export const COMPARE_RESULT_FORMAT = "material-compare/v1";

/**
 * compared: 근거 있는 비교 / insufficient: AI가 비교할 수 없다고 판단했거나 모든 칸이 "자료에서 확인할 수 없음" /
 * ungrounded: AI는 내용을 냈지만 어디에도 유효한 근거 번호가 없어 앱이 근거 부족으로 처리
 */
export type CompareVerdict = "compared" | "insufficient" | "ungrounded";

export interface CompareResultData {
  format: typeof COMPARE_RESULT_FORMAT;
  verdict: CompareVerdict;
  // 연구별 비교표: 자료 번호마다 행별 result.claims 위치
  studies: { ref: string; rows: Record<CompareStudyRowKey, number> }[];
  // 목록형 항목(공통점·차이점 비교표 칸, 보완 관계, 종합 결과): result.claims 위치 목록
  sections: Record<CompareSectionKey, number[]>;
}

export type ParsedCompare =
  | {
      ok: true;
      comparable: boolean;
      studies: { ref: string; rows: Record<CompareStudyRowKey, AiClaim> }[];
      sections: Record<CompareSectionKey, AiClaim[]>;
      insufficientEvidence: string[];
      // 응답에 들어 있었지만 받은 자료 목록에 없어 버린 연구별 항목 번호(예: M9)
      unknownStudyRefs: string[];
    }
  | { ok: false; message: string };

const notFoundClaim = (): AiClaim => ({ text: NOT_FOUND_TEXT, refs: [], quotes: [] });

/**
 * Gemini가 돌려준 글을 자료 비교 JSON으로 해석한다. 예외를 던지지 않는다.
 * - studies는 넘긴 자료 번호(refs) 순서로 맞추고, 빠진 연구·칸은 "자료에서 확인할 수 없음"으로 채운다.
 * - 넘기지 않은 번호의 연구별 항목은 버리고 unknownStudyRefs에 남긴다.
 * - comparable이 false면 비교 내용은 버리고 근거 부족 사유만 남긴다.
 * - 연구별 내용도 목록 항목도 하나 없으면 쓸 수 없는 응답으로 본다.
 */
export function parseCompareResponse(text: string, refs: string[]): ParsedCompare {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  const root = data as Record<string, unknown>;
  const insufficientEvidence = stringList(root.insufficientEvidence);

  const emptySections = () =>
    Object.fromEntries(COMPARE_SECTION_KEYS.map((key) => [key, [notFoundClaim()]])) as Record<
      CompareSectionKey,
      AiClaim[]
    >;
  const emptyStudies = () =>
    refs.map((ref) => ({
      ref,
      rows: Object.fromEntries(COMPARE_STUDY_ROW_KEYS.map((key) => [key, notFoundClaim()])) as Record<
        CompareStudyRowKey,
        AiClaim
      >,
    }));

  if (root.comparable === false) {
    return {
      ok: true,
      comparable: false,
      studies: emptyStudies(),
      sections: emptySections(),
      insufficientEvidence,
      unknownStudyRefs: [],
    };
  }

  let found = 0;
  const byRef = new Map<string, Record<string, unknown>>();
  const unknownStudyRefs: string[] = [];
  for (const entry of Array.isArray(root.studies) ? root.studies : []) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const ref = typeof e.ref === "string" ? normalizeRef(e.ref) : null;
    if (!ref) continue;
    if (!refs.includes(ref)) {
      if (!unknownStudyRefs.includes(ref)) unknownStudyRefs.push(ref);
      continue;
    }
    if (!byRef.has(ref)) byRef.set(ref, e);
  }
  const studies = refs.map((ref) => {
    const entry = byRef.get(ref);
    const rows = {} as Record<CompareStudyRowKey, AiClaim>;
    for (const key of COMPARE_STUDY_ROW_KEYS) {
      const raw = entry?.[key];
      const claim = toClaim(Array.isArray(raw) ? raw[0] : raw);
      if (claim) found++;
      rows[key] = claim ?? notFoundClaim();
    }
    return { ref, rows };
  });

  const sections = {} as Record<CompareSectionKey, AiClaim[]>;
  const put = (key: CompareSectionKey, value: unknown) => {
    const list = claimList(value);
    if (list.length > 0) found++;
    sections[key] = list.length > 0 ? list : [notFoundClaim()];
  };
  for (const aspect of COMPARE_ASPECT_KEYS) {
    const raw = root[aspect];
    const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    put(`${aspect}Common` as CompareSectionKey, obj.common);
    put(`${aspect}Differences` as CompareSectionKey, obj.differences);
  }
  put("complementarity", root.complementarity);
  put("overall", root.overall);

  if (found === 0) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  return { ok: true, comparable: true, studies, sections, insufficientEvidence, unknownStudyRefs };
}

/**
 * 해석된 비교 응답을 근거 검증까지 마친 저장용 결과로 만든다.
 * - 연구별 칸이 그 연구의 번호를 근거로 들지 않으면(다른 연구 번호만 듦) "확인 필요"로 낮춘다.
 * - 초록·발췌가 부족한 자료(thinRefs)는 근거 부족 사항에 밝힌다.
 * - "자료에서 확인할 수 없음"이 아닌 내용 가운데 유효한 근거 번호가 있는 것이 하나도 없으면 ungrounded.
 */
export function buildCompareResult(
  pack: EvidencePack,
  parsed: Extract<ParsedCompare, { ok: true }>,
  thinRefs: string[] = []
): AiAnalysisResult {
  const claims: AiAnalysisResult["claims"] = [];
  const insufficientEvidence = [...parsed.insufficientEvidence];

  const studies = parsed.studies.map(({ ref, rows }) => {
    const indexes = {} as Record<CompareStudyRowKey, number>;
    for (const key of COMPARE_STUDY_ROW_KEYS) {
      const claim = verifyClaim(pack, rows[key]);
      if (
        claim.text !== NOT_FOUND_TEXT &&
        claim.sources.length > 0 &&
        !claim.sources.some((s) => s.ref === ref)
      ) {
        claim.status = "needs-check";
        insufficientEvidence.push(
          `연구별 비교표의 ${ref} '${COMPARE_STUDY_ROWS[key]}' 칸은 ${ref}가 아닌 다른 자료 번호만 근거로 들어 확인이 필요합니다.`
        );
      }
      indexes[key] = claims.push(claim) - 1;
    }
    return { ref, rows: indexes };
  });

  const sections = {} as Record<CompareSectionKey, number[]>;
  for (const key of COMPARE_SECTION_KEYS) {
    sections[key] = verifyClaims(pack, parsed.sections[key]).map(
      (claim) => claims.push(claim) - 1
    );
  }

  if (parsed.unknownStudyRefs.length > 0) {
    insufficientEvidence.push(
      `응답에 선택하지 않은 자료 번호(${parsed.unknownStudyRefs.join(", ")})의 연구별 내용이 있어 제외했습니다.`
    );
  }
  for (const ref of thinRefs) {
    insufficientEvidence.push(`${ref}은(는) 초록·본문 발췌가 부족해 비교 근거가 제한적입니다.`);
  }

  const content = claims.filter((c) => c.text !== NOT_FOUND_TEXT);
  let verdict: CompareVerdict = "compared";
  if (!parsed.comparable || content.length === 0) {
    verdict = "insufficient";
  } else if (!content.some((c) => c.sources.length > 0)) {
    verdict = "ungrounded";
    insufficientEvidence.unshift(
      `비교 내용에 확인 가능한 근거 자료 번호가 없어 ${COMPARE_INSUFFICIENT_TEXT}.`
    );
  }

  const overall = sections.overall.map((i) => claims[i].text).filter((t) => t !== NOT_FOUND_TEXT);
  const data: CompareResultData = { format: COMPARE_RESULT_FORMAT, verdict, studies, sections };
  return {
    summary:
      verdict === "compared" ? overall.join(" ") || NOT_FOUND_TEXT : COMPARE_INSUFFICIENT_TEXT,
    claims,
    insufficientEvidence,
    data: data as unknown as Record<string, unknown>,
  };
}

type StoredClaim = AiAnalysisResult["claims"][number];

/** 저장된 결과가 자료 비교 형식이면 판정·연구별 비교표·공통점/차이점 비교표·항목별 주장을 돌려준다(아니면 null). */
export function readCompareResult(result: AiAnalysisResult | null): {
  verdict: CompareVerdict;
  studies: { ref: string; rows: { key: CompareStudyRowKey; label: string; claim: StoredClaim | null }[] }[];
  aspects: { key: CompareAspectKey; label: string; common: StoredClaim[]; differences: StoredClaim[] }[];
  sections: Record<CompareSectionKey, { label: string; claims: StoredClaim[] }>;
} | null {
  const data = result?.data as Partial<CompareResultData> | undefined;
  if (!result || data?.format !== COMPARE_RESULT_FORMAT || !data.sections || !Array.isArray(data.studies)) {
    return null;
  }
  const pick = (indexes: number[] | undefined) =>
    (indexes ?? []).map((i) => result.claims[i]).filter((c): c is StoredClaim => !!c);
  const sections = {} as Record<CompareSectionKey, { label: string; claims: StoredClaim[] }>;
  for (const key of COMPARE_SECTION_KEYS) {
    sections[key] = { label: COMPARE_SECTIONS[key], claims: pick(data.sections[key]) };
  }
  return {
    verdict: data.verdict ?? "compared",
    studies: data.studies.map((study) => ({
      ref: study.ref,
      rows: COMPARE_STUDY_ROW_KEYS.map((key) => ({
        key,
        label: COMPARE_STUDY_ROWS[key],
        claim: result.claims[study.rows?.[key]] ?? null,
      })),
    })),
    aspects: COMPARE_ASPECT_KEYS.map((key) => ({
      key,
      label: COMPARE_ASPECTS[key],
      common: sections[`${key}Common` as CompareSectionKey].claims,
      differences: sections[`${key}Differences` as CompareSectionKey].claims,
    })),
    sections,
  };
}

export interface MaterialCompareRequest {
  materialIds: unknown;
  projectId?: unknown;
}

/**
 * ② 자료 비교를 실행한다. 예외를 던지지 않는다.
 * - 자료가 2건 미만이거나 10건을 넘을 때, 고른 자료를 찾을 수 없을 때, 초록·발췌가 있는 자료가 2건 미만일 때,
 *   길이 제한 등으로 실제로 넘길 자료가 2건 미만일 때, AI 키가 없을 때: AI를 부르지 않고(외부 요청 없이) 안내만 한다.
 * - 호출 오류·시간 초과·형식 오류: 실패 기록(compare, failed)을 남긴다.
 * - 성공: 근거 검증까지 마친 비교 결과를 완료 기록으로 저장한다(근거 부족 판정도 완료로 저장).
 */
export async function runMaterialCompare(request: MaterialCompareRequest): Promise<AnalysisRunResult> {
  const ids: string[] = [];
  for (const id of Array.isArray(request.materialIds) ? request.materialIds : []) {
    if (typeof id === "string" && id.trim() && !ids.includes(id.trim())) ids.push(id.trim());
  }
  if (ids.length < COMPARE_MIN_MATERIALS) {
    return {
      ok: false,
      stage: "precondition",
      message: `비교할 연구 자료를 ${COMPARE_MIN_MATERIALS}건 이상 선택하세요. (현재 ${ids.length}건)`,
    };
  }
  if (ids.length > COMPARE_MAX_MATERIALS) {
    return {
      ok: false,
      stage: "precondition",
      message: `자료는 최대 ${COMPARE_MAX_MATERIALS}건까지 비교할 수 있습니다. (현재 ${ids.length}건)`,
    };
  }

  const store = getStore();
  const materials: ResearchMaterial[] = [];
  for (const id of ids) {
    const material = await store.getMaterial(id);
    if (!material) {
      return {
        ok: false,
        stage: "precondition",
        message: "선택한 자료 중 찾을 수 없는 자료가 있습니다. 화면을 새로고침한 뒤 다시 선택하세요.",
      };
    }
    materials.push(material);
  }
  if (materials.filter(hasAnalyzableContent).length < COMPARE_MIN_MATERIALS) {
    return {
      ok: false,
      stage: "precondition",
      message: `비교하려면 초록이나 본문 발췌가 있는 자료가 ${COMPARE_MIN_MATERIALS}건 이상 필요합니다. 자료 수정 화면에서 내용을 입력하거나 다른 자료를 선택하세요.`,
    };
  }

  const pack = buildEvidencePack(materials);
  if (pack.items.length < COMPARE_MIN_MATERIALS) {
    return {
      ok: false,
      stage: "precondition",
      message: "길이 제한으로 비교에 넘길 수 있는 자료가 2건 미만입니다. 선택한 자료 수를 줄여 다시 시도하세요.",
    };
  }

  const projectIds = [...new Set(materials.map((m) => m.projectId))];
  const requestedProject = typeof request.projectId === "string" ? request.projectId.trim() : "";
  const projectId =
    projectIds.length === 1 && (!requestedProject || requestedProject === projectIds[0])
      ? projectIds[0]
      : null;

  const firstTitle = Array.from(materials[0].title);
  const base = {
    kind: "compare" as const,
    title: `「${firstTitle.slice(0, 30).join("")}${firstTitle.length > 30 ? "…" : ""}」 외 ${ids.length - 1}건 비교`,
    request: `자료 비교 (${ids.length}건)`,
    projectId,
    materialIds: ids,
    evidence: evidenceRefs(pack),
    excludedMaterialIds: pack.excluded.map((x) => x.materialId),
    model: ANALYSIS_CONFIG.model,
  };

  const call = await callGemini(buildMaterialComparePrompt(pack), ANALYSIS_CONFIG);
  if (!call.ok) {
    if (call.error === "not-configured") {
      return {
        ok: false,
        stage: "precondition",
        message:
          "AI 분석 기능이 연결되어 있지 않습니다. 서버에 GEMINI_API_KEY 환경변수를 설정하면 사용할 수 있습니다.",
      };
    }
    return saveFailure(base, call.message);
  }

  const refs = pack.items.map((item) => item.ref);
  const parsed = parseCompareResponse(call.text, refs);
  if (!parsed.ok) {
    return saveFailure(base, parsed.message);
  }

  const byId = new Map(materials.map((m) => [m.id, m]));
  const thinRefs = pack.items
    .filter((item) => {
      const m = byId.get(item.materialId);
      return m ? !hasAnalyzableContent(m) : false;
    })
    .map((item) => item.ref);

  const saved = await saveAnalysis({
    ...base,
    status: "completed",
    result: buildCompareResult(pack, parsed, thinRefs),
  });
  return saved.ok
    ? { ok: true, analysis: saved.analysis }
    : { ok: false, stage: "failed", message: saved.message };
}

// ── ③ 연구 동향 ────────────────────────────────────────────────

/**
 * 연구 동향 전용 설정. 8개 항목 + 시기별 내용이라 응답이 길어 출력 한도만 늘린다.
 * (요약·Q&A·비교가 쓰는 ANALYSIS_CONFIG는 그대로 둔다.)
 */
export const TREND_CONFIG: GeminiRequestConfig = { ...ANALYSIS_CONFIG, maxOutputTokens: 8192 };

/** 연구 동향 결과의 data에 넣는 형식 이름. 요약·Q&A·비교 형식과 구분된다. */
export const TREND_RESULT_FORMAT = "research-trend/v1";

/**
 * analyzed: 근거 있는 동향 분석 / insufficient: AI가 분석할 수 없다고 판단했거나 모든 항목이 "자료에서 확인할 수 없음" /
 * ungrounded: AI는 내용을 냈지만 어디에도 유효한 근거 번호가 없어 앱이 근거 부족으로 처리
 */
export type TrendVerdict = "analyzed" | "insufficient" | "ungrounded";

/** 제외 사유: 초록·발췌 부족(thin) 또는 근거 묶음의 개수·길이 제한(evidence.ts). */
export type TrendExclusionReason = "thin" | ExclusionReason;

export const TREND_EXCLUSION_LABEL: Record<TrendExclusionReason, string> = {
  thin: "초록·본문 발췌 부족",
  duplicate: "중복 자료",
  "max-materials": "최대 자료 수 초과",
  "total-length": "전체 길이 제한 초과",
};

export interface TrendScope {
  projectId: string | null;
  projectName: string | null;
  materialType: string | null;
  label: string; // 예) "전체 연구 자료", "프로젝트 「…」 · 학술지 논문"
}

export interface TrendResultData {
  format: typeof TREND_RESULT_FORMAT;
  verdict: TrendVerdict;
  scope: TrendScope;
  counts: { scope: number; analyzed: number; thin: number; limitExcluded: number };
  // 연도별 자료 수(앱 집계): 범위 전체 / 분석에 사용
  distribution: TrendYearDistribution;
  noYearRefs: string[];
  keywords: KeywordCount[]; // 분석 자료 전체의 등록 키워드 집계
  periods: (TrendPeriod & {
    keywords: KeywordCount[]; // 그 시기 자료의 등록 키워드 집계
    rows: Record<TrendPeriodRowKey, number[]>; // AI 분석(result.claims 위치)
  })[];
  limitations: string[]; // 앱이 판단한 일반화 제한 안내
  excluded: { materialId: string; title: string; year: string; reason: TrendExclusionReason }[];
  sections: Record<TrendSectionKey, number[]>;
}

export type ParsedTrend =
  | {
      ok: true;
      analyzable: boolean;
      periods: Record<string, Record<TrendPeriodRowKey, AiClaim[]>>;
      sections: Record<TrendSectionKey, AiClaim[]>;
      insufficientEvidence: string[];
      unknownPeriods: string[]; // 앱이 주지 않은 시기 id(버림)
    }
  | { ok: false; message: string };

/**
 * Gemini가 돌려준 글을 연구 동향 JSON으로 해석한다. 예외를 던지지 않는다.
 * - periods는 앱이 정한 시기 id(P1~)만 받고, 빠진 시기·항목은 "자료에서 확인할 수 없음"으로 채운다.
 * - analyzable이 false면 분석 내용은 버리고 근거 부족 사유만 남긴다.
 * - 시기별 내용도 목록 항목도 하나 없으면 쓸 수 없는 응답으로 본다.
 */
export function parseTrendResponse(text: string, periodIds: readonly string[]): ParsedTrend {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  const root = data as Record<string, unknown>;
  const insufficientEvidence = stringList(root.insufficientEvidence);
  const emptyRows = () =>
    Object.fromEntries(TREND_PERIOD_ROW_KEYS.map((key) => [key, [notFoundClaim()]])) as Record<
      TrendPeriodRowKey,
      AiClaim[]
    >;

  if (root.analyzable === false) {
    return {
      ok: true,
      analyzable: false,
      periods: Object.fromEntries(periodIds.map((id) => [id, emptyRows()])),
      sections: Object.fromEntries(
        TREND_SECTION_KEYS.map((key) => [key, [notFoundClaim()]])
      ) as Record<TrendSectionKey, AiClaim[]>,
      insufficientEvidence,
      unknownPeriods: [],
    };
  }

  let found = 0;
  const unknownPeriods: string[] = [];
  const byId = new Map<string, Record<string, unknown>>();
  for (const entry of Array.isArray(root.periods) ? root.periods : []) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const id = typeof e.period === "string" ? e.period.trim().toUpperCase() : "";
    if (!id) continue;
    if (!periodIds.includes(id)) {
      if (!unknownPeriods.includes(id)) unknownPeriods.push(id);
      continue;
    }
    if (!byId.has(id)) byId.set(id, e);
  }
  const periods: Record<string, Record<TrendPeriodRowKey, AiClaim[]>> = {};
  for (const id of periodIds) {
    const entry = byId.get(id);
    const rows = {} as Record<TrendPeriodRowKey, AiClaim[]>;
    for (const key of TREND_PERIOD_ROW_KEYS) {
      const list = claimList(entry?.[key]);
      if (list.length > 0) found++;
      rows[key] = list.length > 0 ? list : [notFoundClaim()];
    }
    periods[id] = rows;
  }

  const sections = {} as Record<TrendSectionKey, AiClaim[]>;
  for (const key of TREND_SECTION_KEYS) {
    const list = claimList(root[key]);
    if (list.length > 0) found++;
    sections[key] = list.length > 0 ? list : [notFoundClaim()];
  }

  if (found === 0) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  return { ok: true, analyzable: true, periods, sections, insufficientEvidence, unknownPeriods };
}

/** 앱이 계산한 동향 통계(연도 분포·시기·키워드·제외 목록 등). AI 응답과 무관하다. */
export type TrendStats = Omit<TrendResultData, "format" | "verdict" | "periods" | "sections"> & {
  periods: (TrendPeriod & { keywords: KeywordCount[] })[];
};

/**
 * 해석된 동향 응답을 근거 검증까지 마친 저장용 결과로 만든다.
 * - 시기별 내용이 그 시기에 속하지 않은 자료 번호를 근거로 들면 "확인 필요"로 낮추고 안내를 남긴다.
 * - "자료에서 확인할 수 없음"이 아닌 내용 가운데 유효한 근거 번호가 있는 것이 하나도 없으면 ungrounded.
 */
export function buildTrendResult(
  pack: EvidencePack,
  stats: TrendStats,
  parsed: Extract<ParsedTrend, { ok: true }>
): AiAnalysisResult {
  const claims: AiAnalysisResult["claims"] = [];
  const insufficientEvidence = [...parsed.insufficientEvidence];

  const periods = stats.periods.map((period) => {
    const rows = {} as Record<TrendPeriodRowKey, number[]>;
    for (const key of TREND_PERIOD_ROW_KEYS) {
      rows[key] = verifyClaims(pack, parsed.periods[period.id]?.[key] ?? [notFoundClaim()]).map(
        (claim) => {
          const outside = claim.sources.filter((s) => !period.refs.includes(s.ref)).map((s) => s.ref);
          if (claim.text !== NOT_FOUND_TEXT && outside.length > 0) {
            claim.status = "needs-check";
            insufficientEvidence.push(
              `${period.label} '${TREND_PERIOD_ROWS[key]}'에 그 시기가 아닌 자료 번호(${outside.join(", ")})가 근거로 쓰여 확인이 필요합니다.`
            );
          }
          return claims.push(claim) - 1;
        }
      );
    }
    return { ...period, rows };
  });

  const sections = {} as Record<TrendSectionKey, number[]>;
  for (const key of TREND_SECTION_KEYS) {
    sections[key] = verifyClaims(pack, parsed.sections[key]).map(
      (claim) => claims.push(claim) - 1
    );
  }
  if (parsed.unknownPeriods.length > 0) {
    insufficientEvidence.push(
      `응답에 앱이 나누지 않은 시기(${parsed.unknownPeriods.join(", ")})가 있어 제외했습니다.`
    );
  }

  const content = claims.filter((c) => c.text !== NOT_FOUND_TEXT);
  let verdict: TrendVerdict = "analyzed";
  if (!parsed.analyzable || content.length === 0) {
    verdict = "insufficient";
  } else if (!content.some((c) => c.sources.length > 0)) {
    verdict = "ungrounded";
    insufficientEvidence.unshift(
      `분석 내용에 확인 가능한 근거 자료 번호가 없어 ${TREND_INSUFFICIENT_TEXT}.`
    );
  }

  const overall = sections.overall.map((i) => claims[i].text).filter((t) => t !== NOT_FOUND_TEXT);
  const data: TrendResultData = { ...stats, format: TREND_RESULT_FORMAT, verdict, periods, sections };
  return {
    summary:
      verdict === "analyzed" ? overall.join(" ") || NOT_FOUND_TEXT : TREND_INSUFFICIENT_TEXT,
    claims,
    insufficientEvidence,
    data: data as unknown as Record<string, unknown>,
  };
}

/** 저장된 결과가 연구 동향 형식이면 앱 집계와 항목별 주장을 돌려준다(아니면 null). */
export function readTrendResult(result: AiAnalysisResult | null): {
  verdict: TrendVerdict;
  data: TrendResultData;
  periods: (TrendResultData["periods"][number] & {
    claims: Record<TrendPeriodRowKey, { label: string; claims: StoredClaim[] }>;
  })[];
  sections: Record<TrendSectionKey, { label: string; claims: StoredClaim[] }>;
} | null {
  const data = result?.data as Partial<TrendResultData> | undefined;
  if (
    !result ||
    data?.format !== TREND_RESULT_FORMAT ||
    !data.sections ||
    !Array.isArray(data.periods) ||
    !data.distribution
  ) {
    return null;
  }
  const pick = (indexes: number[] | undefined) =>
    (indexes ?? []).map((i) => result.claims[i]).filter((c): c is StoredClaim => !!c);
  const sections = {} as Record<TrendSectionKey, { label: string; claims: StoredClaim[] }>;
  for (const key of TREND_SECTION_KEYS) {
    sections[key] = { label: TREND_SECTIONS[key], claims: pick(data.sections[key]) };
  }
  const full = data as TrendResultData;
  return {
    verdict: full.verdict ?? "analyzed",
    data: full,
    periods: full.periods.map((period) => ({
      ...period,
      claims: Object.fromEntries(
        TREND_PERIOD_ROW_KEYS.map((key) => [
          key,
          { label: TREND_PERIOD_ROWS[key], claims: pick(period.rows?.[key]) },
        ])
      ) as Record<TrendPeriodRowKey, { label: string; claims: StoredClaim[] }>,
    })),
    sections,
  };
}

/**
 * 근거 묶음에 넣을 순서: 연도별로 돌아가며 한 건씩(오래된 연도부터, 연도 없는 자료는 맨 뒤).
 * 개수·길이 제한에 걸려도 특정 시기만 통째로 빠지지 않게 한다.
 */
function trendPriorityOrder(materials: readonly ResearchMaterial[]): ResearchMaterial[] {
  const groups = new Map<number, ResearchMaterial[]>();
  const noYear: ResearchMaterial[] = [];
  for (const m of materials) {
    const y = yearNumber(m);
    if (y === null) noYear.push(m);
    else groups.set(y, [...(groups.get(y) ?? []), m]);
  }
  const lists = [...[...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l), noYear];
  const order: ResearchMaterial[] = [];
  for (let i = 0; order.length < materials.length; i++) {
    for (const list of lists) if (list[i]) order.push(list[i]);
  }
  return order;
}

/** 발행 연도순(연도 없는 자료는 맨 뒤, 같은 연도는 원래 순서). */
function byYearAsc(materials: readonly ResearchMaterial[]): ResearchMaterial[] {
  return materials
    .map((m, i) => ({ m, i, y: yearNumber(m) }))
    .sort((a, b) => (a.y ?? Infinity) - (b.y ?? Infinity) || a.i - b.i)
    .map((x) => x.m);
}

export interface TrendAnalysisRequest {
  projectId?: unknown;
  materialType?: unknown;
}

/**
 * 분석 범위(전체 / 프로젝트 / 프로젝트·자료 유형 필터)의 자료로 근거 묶음과 앱 집계를 만든다.
 * AI를 부르지 않는다. 화면 미리보기와 같은 규칙을 쓰도록 실행과 분리했다.
 */
export async function prepareTrendAnalysis(request: TrendAnalysisRequest): Promise<
  | { ok: true; pack: EvidencePack; stats: TrendStats; scopeMaterials: ResearchMaterial[] }
  | { ok: false; message: string }
> {
  const store = getStore();
  const projectId = typeof request.projectId === "string" ? request.projectId.trim() : "";
  const typeRaw = typeof request.materialType === "string" ? request.materialType.trim() : "";
  const project = projectId ? await store.getProject(projectId) : undefined;
  if (projectId && !project) {
    return { ok: false, message: "선택한 프로젝트를 찾을 수 없습니다. 화면을 새로고침한 뒤 다시 선택하세요." };
  }
  const materialType = typeRaw ? parseMaterialType(typeRaw) : null;
  if (typeRaw && !materialType) {
    return { ok: false, message: "알 수 없는 자료 유형입니다." };
  }

  const scopeMaterials = (await store.listAllMaterials()).filter(
    (m) => (!projectId || m.projectId === projectId) && (!materialType || m.materialType === materialType)
  );
  const label =
    [
      project ? `프로젝트 「${project.name}」` : "전체 연구 자료",
      materialType ? MATERIAL_TYPE_LABEL[materialType] : "",
    ]
      .filter(Boolean)
      .join(" · ");
  if (scopeMaterials.length === 0) {
    return { ok: false, message: `분석 범위(${label})에 연구 자료가 없습니다.` };
  }
  const analyzable = scopeMaterials.filter(hasAnalyzableContent);
  if (analyzable.length < TREND_MIN_ANALYZED) {
    return {
      ok: false,
      message: `연구 동향을 분석하려면 초록이나 본문 발췌가 있는 자료가 ${TREND_MIN_ANALYZED}건 이상 필요합니다. (현재 ${analyzable.length}건)`,
    };
  }

  // 1차: 연도별로 고르게 넣어 제한에 걸리는 자료를 정하고, 2차: 들어간 자료만 연도순으로 번호를 다시 붙인다.
  const firstPass = buildEvidencePack(trendPriorityOrder(analyzable));
  const includedIds = new Set(firstPass.items.map((item) => item.materialId));
  const pack = buildEvidencePack(byYearAsc(analyzable.filter((m) => includedIds.has(m.id))));

  const byId = new Map(scopeMaterials.map((m) => [m.id, m]));
  const analyzedIds = new Set(pack.items.map((item) => item.materialId));
  const distribution = yearDistribution(
    scopeMaterials.map((m) => ({ year: m.year ?? "", analyzed: analyzedIds.has(m.id) }))
  );
  const dated = pack.items
    .map((item) => ({ ref: item.ref, year: yearNumber(item) }))
    .filter((d): d is { ref: string; year: number } => d.year !== null);
  const noYearRefs = pack.items.filter((item) => yearNumber(item) === null).map((item) => item.ref);
  const keywordsOf = (refs: readonly string[]) =>
    countKeywords(pack.items.filter((item) => refs.includes(item.ref)).map((item) => item.keywords));
  const periods = buildTrendPeriods(dated).map((p) => ({ ...p, keywords: keywordsOf(p.refs) }));

  const excluded: TrendStats["excluded"] = [
    ...scopeMaterials
      .filter((m) => !hasAnalyzableContent(m))
      .map((m) => ({ materialId: m.id, title: m.title, year: m.year ?? "", reason: "thin" as const })),
    ...firstPass.excluded.map((x) => ({
      materialId: x.materialId,
      title: x.title,
      year: byId.get(x.materialId)?.year ?? "",
      reason: x.reason,
    })),
  ];
  const thin = excluded.filter((x) => x.reason === "thin").length;

  const stats: TrendStats = {
    scope: {
      projectId: project?.id ?? null,
      projectName: project?.name ?? null,
      materialType,
      label,
    },
    counts: {
      scope: scopeMaterials.length,
      analyzed: pack.items.length,
      thin,
      limitExcluded: excluded.length - thin,
    },
    distribution,
    noYearRefs,
    keywords: keywordsOf(pack.items.map((item) => item.ref)),
    periods,
    limitations: trendLimitations({
      analyzedCount: pack.items.length,
      periods,
      datedAnalyzed: dated.length,
      distinctYears: [...new Set(dated.map((d) => d.year))].sort((a, b) => a - b),
      noYearAnalyzed: noYearRefs.length,
      thinCount: thin,
      limitExcludedCount: excluded.length - thin,
    }),
    excluded,
  };
  return { ok: true, pack, stats, scopeMaterials };
}

/**
 * ③ 연구 동향 분석을 실행한다. 예외를 던지지 않는다.
 * - 범위에 자료가 없거나 초록·발췌가 있는 자료가 2건 미만이거나, 프로젝트·유형 값이 잘못됐거나, AI 키가 없을 때:
 *   AI를 부르지 않고(외부 요청 없이) 안내만 한다.
 * - 호출 오류·시간 초과·형식 오류: 실패 기록(trend, failed)을 남긴다.
 * - 성공: 근거 검증과 앱 집계(연도 분포·시기·제외 목록)를 함께 완료 기록으로 저장한다.
 */
export async function runTrendAnalysis(request: TrendAnalysisRequest): Promise<AnalysisRunResult> {
  const prepared = await prepareTrendAnalysis(request);
  if (!prepared.ok) {
    return { ok: false, stage: "precondition", message: prepared.message };
  }
  const { pack, stats, scopeMaterials } = prepared;

  const base = {
    kind: "trend" as const,
    title: `연구 동향: ${stats.scope.label}`,
    request: stats.scope.label,
    projectId: stats.scope.projectId,
    materialIds: scopeMaterials.map((m) => m.id),
    evidence: evidenceRefs(pack),
    excludedMaterialIds: stats.excluded.map((x) => x.materialId),
    model: TREND_CONFIG.model,
  };

  const yearLines = [
    ...stats.distribution.years.map(
      (y) => `${y.year}년: 범위 ${y.total}건 / 분석 사용 ${y.analyzed}건`
    ),
    `연도 없음: 범위 ${stats.distribution.noYear.total}건 / 분석 사용 ${stats.distribution.noYear.analyzed}건`,
  ];
  const call = await callGemini(
    buildTrendPrompt(pack, {
      scopeLabel: stats.scope.label,
      periods: stats.periods,
      noYearRefs: stats.noYearRefs,
      yearLines,
      limitations: stats.limitations,
    }),
    TREND_CONFIG
  );
  if (!call.ok) {
    if (call.error === "not-configured") {
      return {
        ok: false,
        stage: "precondition",
        message:
          "AI 분석 기능이 연결되어 있지 않습니다. 서버에 GEMINI_API_KEY 환경변수를 설정하면 사용할 수 있습니다.",
      };
    }
    return saveFailure(base, call.message);
  }

  const parsed = parseTrendResponse(call.text, stats.periods.map((p) => p.id));
  if (!parsed.ok) {
    return saveFailure(base, parsed.message);
  }

  const saved = await saveAnalysis({
    ...base,
    status: "completed",
    result: buildTrendResult(pack, stats, parsed),
  });
  return saved.ok
    ? { ok: true, analysis: saved.analysis }
    : { ok: false, stage: "failed", message: saved.message };
}

// ── ④ 연구 공백 ────────────────────────────────────────────────

/** 연구 공백 전용 설정. 8개 항목 + 근거 성격 표시라 응답이 길어 출력 한도만 늘린다(ANALYSIS_CONFIG는 그대로). */
export const GAP_CONFIG: GeminiRequestConfig = { ...ANALYSIS_CONFIG, maxOutputTokens: 8192 };

/** 연구 공백 결과의 data에 넣는 형식 이름. 요약·Q&A·비교·동향 형식과 구분된다. */
export const GAP_RESULT_FORMAT = "research-gap/v1";

/**
 * analyzed: 근거 있는 공백 분석 / insufficient: AI가 판단할 수 없다고 했거나 모든 항목이 "자료에서 확인할 수 없음" /
 * ungrounded: AI는 내용을 냈지만 어디에도 유효한 근거 번호가 없어 앱이 근거 부족으로 처리
 */
export type GapVerdict = "analyzed" | "insufficient" | "ungrounded";

/**
 * 내용 하나의 성격(앱이 최종 판정).
 * fact: 원문(초록·발췌)에서 직접 확인 — 유효한 근거 번호 + 원문 대조된 인용문이 있어야 함
 * inference: AI의 추론(공백·검토 영역 항목, 또는 원문 인용이 확인되지 않은 내용)
 * memo: 사용자 메모에서 나온 내용(자료의 객관적 내용 아님)
 */
export type GapBasis = "fact" | "inference" | "memo";

export const GAP_BASIS_LABEL: Record<GapBasis, string> = {
  fact: "원문에서 확인",
  inference: "AI 추론",
  memo: "사용자 메모 기반",
};

/**
 * 앱이 찾아낸 표현 문제.
 * overgeneralized: 등록된 자료 범위를 넘어 학계·분야 전체로 단정
 * absence-claim: 초록·발췌에 없다는 이유로 "다루지 않았다"고 단정
 * unconfirmed-limit: 원문에서 확인되지 않은 연구 대상·방법의 한계
 */
export type GapFlag = "overgeneralized" | "absence-claim" | "unconfirmed-limit";

export const GAP_FLAG_LABEL: Record<GapFlag, string> = {
  overgeneralized: "과도한 일반화 주의",
  "absence-claim": "부재 단정 주의",
  "unconfirmed-limit": "원문 미확인 한계",
};

export interface GapClaimMeta {
  basis: GapBasis;
  aiBasis: "source" | "inference" | null; // AI가 밝힌 성격(참고용)
  label: GapInferenceLabel | null; // 추론·메모 내용의 '탐색 가능성'/'추가 검토 필요'
  flags: GapFlag[];
}

export type GapScope = TrendScope;

export interface GapResultData {
  format: typeof GAP_RESULT_FORMAT;
  verdict: GapVerdict;
  scope: GapScope;
  counts: {
    scope: number;
    analyzed: number;
    thin: number;
    limitExcluded: number;
    abstractOnly: number; // 본문 발췌 없이 초록만 있는 분석 자료
    truncated: number; // 길이 제한으로 일부만 넣은 분석 자료
  };
  fewMaterials: boolean; // 분석 자료가 GAP_FEW_MATERIALS건 미만 → "판단하기 어렵다" 안내
  limitations: string[]; // 앱이 판단한 판단 제한 안내
  abstractOnlyRefs: string[];
  excluded: { materialId: string; title: string; year: string; reason: TrendExclusionReason }[];
  sections: Record<GapSectionKey, number[]>; // result.claims 위치
  meta: GapClaimMeta[]; // result.claims와 같은 순서
}

type GapClaimInput = AiClaim & { aiBasis: "source" | "inference" | null; aiLabel: GapInferenceLabel | null };

export type ParsedGap =
  | {
      ok: true;
      analyzable: boolean;
      sections: Record<GapSectionKey, GapClaimInput[]>;
      insufficientEvidence: string[];
    }
  | { ok: false; message: string };

function gapClaimList(value: unknown): GapClaimInput[] {
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  const result: GapClaimInput[] = [];
  for (const raw of list) {
    const claim = toClaim(raw);
    if (!claim) continue;
    const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const basis = typeof r.basis === "string" ? r.basis.trim().toLowerCase() : "";
    const label = typeof r.label === "string" ? r.label.trim() : "";
    result.push({
      ...claim,
      aiBasis: basis === "source" || basis === "inference" ? basis : null,
      aiLabel: (GAP_INFERENCE_LABELS as readonly string[]).includes(label)
        ? (label as GapInferenceLabel)
        : null,
    });
  }
  return result;
}

const gapNotFound = (): GapClaimInput => ({ ...notFoundClaim(), aiBasis: null, aiLabel: null });

/**
 * Gemini가 돌려준 글을 연구 공백 JSON으로 해석한다. 예외를 던지지 않는다.
 * - analyzable이 false거나 "판단하기 어렵다" 문구면 분석 내용은 버리고 근거 부족 사유만 남긴다.
 * - 빠진 항목은 "자료에서 확인할 수 없음"으로 채우고, 8개 항목이 모두 비면 쓸 수 없는 응답으로 본다.
 */
export function parseGapResponse(text: string): ParsedGap {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  const root = data as Record<string, unknown>;
  const insufficientEvidence = stringList(root.insufficientEvidence);
  const emptySections = () =>
    Object.fromEntries(GAP_SECTION_KEYS.map((key) => [key, [gapNotFound()]])) as Record<
      GapSectionKey,
      GapClaimInput[]
    >;
  const insufficientPhrase = GAP_INSUFFICIENT_TEXT.replace(/\s/g, "");
  const saysInsufficient = GAP_SECTION_KEYS.some((key) =>
    gapClaimList(root[key]).some((c) => c.text.replace(/[.。\s]/g, "") === insufficientPhrase)
  );
  if (root.analyzable === false || saysInsufficient) {
    return { ok: true, analyzable: false, sections: emptySections(), insufficientEvidence };
  }

  let found = 0;
  const sections = {} as Record<GapSectionKey, GapClaimInput[]>;
  for (const key of GAP_SECTION_KEYS) {
    const list = gapClaimList(root[key]);
    if (list.length > 0) found++;
    sections[key] = list.length > 0 ? list : [gapNotFound()];
  }
  if (found === 0) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  return { ok: true, analyzable: true, sections, insufficientEvidence };
}

// 등록된 자료 범위를 넘어 단정하는 표현(학계·분야 전체, "전혀", "연구된 바 없다", "최초" 등).
const OVERGENERAL_PATTERNS: RegExp[] = [
  /학계|학문\s*전체|분야\s*전체|분야\s*전반|세계\s*최초|국내\s*최초/,
  /(전혀|아무도|어떤\s*연구도|단\s*한\s*편도)/,
  /연구(되지|된\s*적이?|된\s*바가?|가)\s*(않|없|전무)/,
  /(선행\s*연구|기존\s*연구)(가|는)?\s*(없|전무|부재)/,
  /최초로|처음으로\s*(제기|시도|밝)/,
];
// 초록·발췌에 없다는 이유로 연구가 다루지 않았다고 단정하는 표현.
const ABSENCE_PATTERNS: RegExp[] = [
  /(다루|언급하|고려하|검토하|분석하|살펴보)지\s*않(았|는다|음|고)/,
  /(다루|언급|고려|검토)(되지|한\s*적이?)\s*(않|없)/,
];

/** 표현만 보고 과도한 일반화·부재 단정을 찾는다(앱 규칙, AI 판단과 무관). */
export function detectGapFlags(text: string): GapFlag[] {
  const flags: GapFlag[] = [];
  if (OVERGENERAL_PATTERNS.some((re) => re.test(text))) flags.push("overgeneralized");
  if (ABSENCE_PATTERNS.some((re) => re.test(text))) flags.push("absence-claim");
  return flags;
}

const MEMO_MARK = /\(?\s*사용자\s*메모\s*기반\s*\)?/;

/** 앱이 계산한 공백 분석 통계(범위·자료 수·판단 제한·제외 목록). AI 응답과 무관하다. */
export type GapStats = Omit<GapResultData, "format" | "verdict" | "sections" | "meta">;

/**
 * 해석된 공백 응답을 근거 검증까지 마친 저장용 결과로 만든다.
 * - 성격 판정: 공백·검토 항목은 항상 AI 추론. 사실 항목도 유효한 근거 번호와 원문 대조된 인용문이 있어야 '원문에서 확인',
 *   아니면 AI 추론('추가 검토 필요')으로 낮춘다. 메모 기반 내용은 따로 구분한다.
 * - 연구 대상·방법의 한계가 원문에서 확인되지 않으면 '확인 필요'로 낮추고 안내를 남긴다.
 * - 학계 전체로 단정하거나 초록·발췌에 없다는 이유로 "다루지 않았다"고 단정하면 '확인 필요'로 낮추고 안내를 남긴다.
 */
export function buildGapResult(
  pack: EvidencePack,
  stats: GapStats,
  parsed: Extract<ParsedGap, { ok: true }>
): AiAnalysisResult {
  const claims: AiAnalysisResult["claims"] = [];
  const meta: GapClaimMeta[] = [];
  const insufficientEvidence = [...parsed.insufficientEvidence];
  const notes = new Set<string>();
  const downgrade = (claim: AiAnalysisResult["claims"][number]) => {
    if (claim.status === "supported") claim.status = "needs-check";
  };

  const sections = {} as Record<GapSectionKey, number[]>;
  for (const key of GAP_SECTION_KEYS) {
    const nature = GAP_SECTION_NATURE[key];
    sections[key] = parsed.sections[key].map((input) => {
      const claim = verifyClaim(pack, input);
      const isContent = claim.text !== NOT_FOUND_TEXT;
      const hasVerifiedQuote = claim.quotes.some((q) => q.status === "verified");
      const memoBased =
        MEMO_MARK.test(claim.text) ||
        (claim.quotes.length > 0 && claim.quotes.every((q) => q.status === "memo-only"));

      let basis: GapBasis;
      if (memoBased) basis = "memo";
      else if (nature.basis === "inference" || input.aiBasis === "inference") basis = "inference";
      else basis = claim.sources.length > 0 && hasVerifiedQuote ? "fact" : "inference";

      const flags: GapFlag[] = isContent ? detectGapFlags(claim.text) : [];
      if (isContent && nature.required && basis !== "fact") {
        flags.push("unconfirmed-limit");
      }
      if (flags.length > 0) downgrade(claim);
      if (isContent && memoBased) downgrade(claim);

      for (const flag of flags) {
        notes.add(
          flag === "overgeneralized"
            ? `'${GAP_SECTIONS[key]}'에 등록된 자료의 범위를 넘어 학계·분야 전체로 단정하는 표현이 있어 확인이 필요합니다. 공백은 ${GAP_SCOPE_PHRASE}으로만 볼 수 있습니다.`
            : flag === "absence-claim"
              ? `'${GAP_SECTIONS[key]}'에 초록·발췌에 없다는 이유로 연구가 다루지 않았다고 단정하는 표현이 있어 확인이 필요합니다. 초록·발췌에 없는 내용도 원문 전체에서는 다뤘을 수 있습니다.`
              : `'${GAP_SECTIONS[key]}'의 내용이 원문 인용으로 확인되지 않아 AI 추론으로 분류했습니다. 실제 자료에서 확인되는 한계인지 원문을 확인하세요.`
        );
      }

      let label: GapInferenceLabel | null = null;
      if (isContent && basis !== "fact") {
        // AI가 붙인 표시는 성격상 추론인 항목에서만 받고, 나머지는 '추가 검토 필요'로 둔다.
        label = nature.basis === "inference" && basis === "inference" ? input.aiLabel ?? nature.defaultLabel : "추가 검토 필요";
      }
      meta.push({ basis, aiBasis: input.aiBasis, label, flags });
      return claims.push(claim) - 1;
    });
  }
  insufficientEvidence.push(...notes);

  const content = claims.filter((c) => c.text !== NOT_FOUND_TEXT);
  let verdict: GapVerdict = "analyzed";
  if (!parsed.analyzable || content.length === 0) {
    verdict = "insufficient";
  } else if (!content.some((c) => c.sources.length > 0)) {
    verdict = "ungrounded";
    insufficientEvidence.unshift(
      `분석 내용에 확인 가능한 근거 자료 번호가 없어 ${GAP_INSUFFICIENT_TEXT}.`
    );
  }

  const gaps = sections.gapCandidates
    .map((i) => claims[i].text)
    .filter((t) => t !== NOT_FOUND_TEXT);
  const data: GapResultData = { ...stats, format: GAP_RESULT_FORMAT, verdict, sections, meta };
  return {
    summary:
      verdict === "analyzed"
        ? gaps.length > 0
          ? `${GAP_SCOPE_PHRASE}: ${gaps.join(" ")}`
          : NOT_FOUND_TEXT
        : GAP_INSUFFICIENT_TEXT,
    claims,
    insufficientEvidence,
    data: data as unknown as Record<string, unknown>,
  };
}

export type GapStoredClaim = StoredClaim & { meta: GapClaimMeta };

/** 저장된 결과가 연구 공백 형식이면 앱 집계와 항목별 주장(성격 표시 포함)을 돌려준다(아니면 null). */
export function readGapResult(result: AiAnalysisResult | null): {
  verdict: GapVerdict;
  data: GapResultData;
  sections: Record<GapSectionKey, { label: string; claims: GapStoredClaim[] }>;
  basisCounts: Record<GapBasis, number>;
} | null {
  const data = result?.data as Partial<GapResultData> | undefined;
  if (!result || data?.format !== GAP_RESULT_FORMAT || !data.sections || !data.scope || !data.counts) {
    return null;
  }
  const full = data as GapResultData;
  const metaList = Array.isArray(full.meta) ? full.meta : [];
  const basisCounts: Record<GapBasis, number> = { fact: 0, inference: 0, memo: 0 };
  const sections = {} as Record<GapSectionKey, { label: string; claims: GapStoredClaim[] }>;
  for (const key of GAP_SECTION_KEYS) {
    const list: GapStoredClaim[] = [];
    for (const i of full.sections[key] ?? []) {
      const claim = result.claims[i];
      if (!claim) continue;
      const meta: GapClaimMeta = metaList[i] ?? { basis: "inference", aiBasis: null, label: "추가 검토 필요", flags: [] };
      if (claim.text !== NOT_FOUND_TEXT) basisCounts[meta.basis]++;
      list.push({ ...claim, meta });
    }
    sections[key] = { label: GAP_SECTIONS[key], claims: list };
  }
  return { verdict: full.verdict ?? "analyzed", data: full, sections, basisCounts };
}

/** 앱이 판단할 수 있는 판단 제한 안내(자료 수·내용 범위, AI 응답과 무관). */
export function gapLimitations(input: {
  analyzedCount: number;
  abstractOnly: number;
  truncated: number;
  thinCount: number;
  limitExcludedCount: number;
}): string[] {
  const notes: string[] = [];
  if (input.analyzedCount < GAP_FEW_MATERIALS) {
    notes.push(
      `분석에 사용한 자료가 ${input.analyzedCount}건으로 적어 연구 공백을 판단하기 어렵습니다. 아래 내용은 참고용 후보로만 보세요.`
    );
  }
  if (input.abstractOnly > 0) {
    notes.push(
      `본문 발췌 없이 초록만 있는 자료가 ${input.abstractOnly}건입니다. 초록에 없는 내용도 원문 전체에서는 다뤘을 수 있습니다.`
    );
  }
  if (input.truncated > 0) {
    notes.push(`길이 제한으로 일부 내용만 분석에 넣은 자료가 ${input.truncated}건입니다.`);
  }
  if (input.thinCount > 0) {
    notes.push(`초록·본문 발췌가 부족한 자료 ${input.thinCount}건은 분석에서 제외했습니다.`);
  }
  if (input.limitExcludedCount > 0) {
    notes.push(
      `분석에 넘길 수 있는 자료 수·글자 수 제한으로 ${input.limitExcludedCount}건은 분석에서 제외했습니다.`
    );
  }
  return notes;
}

export interface GapAnalysisRequest {
  projectId?: unknown;
  materialType?: unknown;
}

/**
 * 분석 범위(전체 / 프로젝트 / 프로젝트·자료 유형 필터)의 자료로 근거 묶음과 앱 집계를 만든다. AI를 부르지 않는다.
 * 근거 묶음은 evidence.ts의 제한(최대 30건·전체 길이)을 그대로 쓴다.
 */
export async function prepareGapAnalysis(request: GapAnalysisRequest): Promise<
  | { ok: true; pack: EvidencePack; stats: GapStats; scopeMaterials: ResearchMaterial[] }
  | { ok: false; message: string }
> {
  const store = getStore();
  const projectId = typeof request.projectId === "string" ? request.projectId.trim() : "";
  const typeRaw = typeof request.materialType === "string" ? request.materialType.trim() : "";
  const project = projectId ? await store.getProject(projectId) : undefined;
  if (projectId && !project) {
    return { ok: false, message: "선택한 프로젝트를 찾을 수 없습니다. 화면을 새로고침한 뒤 다시 선택하세요." };
  }
  const materialType = typeRaw ? parseMaterialType(typeRaw) : null;
  if (typeRaw && !materialType) {
    return { ok: false, message: "알 수 없는 자료 유형입니다." };
  }

  const scopeMaterials = (await store.listAllMaterials()).filter(
    (m) => (!projectId || m.projectId === projectId) && (!materialType || m.materialType === materialType)
  );
  const label = [
    project ? `프로젝트 「${project.name}」` : "전체 연구 자료",
    materialType ? MATERIAL_TYPE_LABEL[materialType] : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (scopeMaterials.length === 0) {
    return { ok: false, message: `분석 범위(${label})에 연구 자료가 없습니다.` };
  }
  const analyzable = scopeMaterials.filter(hasAnalyzableContent);
  if (analyzable.length < GAP_MIN_ANALYZED) {
    return {
      ok: false,
      message: `연구 공백을 분석하려면 초록이나 본문 발췌가 있는 자료가 ${GAP_MIN_ANALYZED}건 이상 필요합니다. (현재 ${analyzable.length}건) ${GAP_INSUFFICIENT_TEXT}.`,
    };
  }

  const pack = buildEvidencePack(analyzable);
  const byId = new Map(scopeMaterials.map((m) => [m.id, m]));
  const excluded: GapStats["excluded"] = [
    ...scopeMaterials
      .filter((m) => !hasAnalyzableContent(m))
      .map((m) => ({ materialId: m.id, title: m.title, year: m.year ?? "", reason: "thin" as const })),
    ...pack.excluded.map((x) => ({
      materialId: x.materialId,
      title: x.title,
      year: byId.get(x.materialId)?.year ?? "",
      reason: x.reason,
    })),
  ];
  const thin = excluded.filter((x) => x.reason === "thin").length;
  const abstractOnlyRefs = pack.items
    .filter((item) => item.abstract.text && !item.excerpt.text)
    .map((item) => item.ref);
  const truncated = pack.items.filter(
    (item) => item.abstract.truncated || item.excerpt.truncated || item.memo.truncated
  ).length;

  const stats: GapStats = {
    scope: { projectId: project?.id ?? null, projectName: project?.name ?? null, materialType, label },
    counts: {
      scope: scopeMaterials.length,
      analyzed: pack.items.length,
      thin,
      limitExcluded: excluded.length - thin,
      abstractOnly: abstractOnlyRefs.length,
      truncated,
    },
    fewMaterials: pack.items.length < GAP_FEW_MATERIALS,
    limitations: gapLimitations({
      analyzedCount: pack.items.length,
      abstractOnly: abstractOnlyRefs.length,
      truncated,
      thinCount: thin,
      limitExcludedCount: excluded.length - thin,
    }),
    abstractOnlyRefs,
    excluded,
  };
  return { ok: true, pack, stats, scopeMaterials };
}

/**
 * ④ 연구 공백 분석을 실행한다. 예외를 던지지 않는다.
 * - 범위에 자료가 없거나 초록·발췌가 있는 자료가 2건 미만이거나, 프로젝트·유형 값이 잘못됐거나, AI 키가 없을 때:
 *   AI를 부르지 않고(외부 요청 없이) 안내만 한다.
 * - 호출 오류·시간 초과·형식 오류: 실패 기록(gap, failed)을 남긴다.
 * - 성공: 근거 검증·사실/추론 구분·표현 점검 결과와 앱 집계를 함께 완료 기록으로 저장한다.
 */
export async function runGapAnalysis(request: GapAnalysisRequest): Promise<AnalysisRunResult> {
  const prepared = await prepareGapAnalysis(request);
  if (!prepared.ok) {
    return { ok: false, stage: "precondition", message: prepared.message };
  }
  const { pack, stats, scopeMaterials } = prepared;

  const base = {
    kind: "gap" as const,
    title: `연구 공백: ${stats.scope.label}`,
    request: stats.scope.label,
    projectId: stats.scope.projectId,
    materialIds: scopeMaterials.map((m) => m.id),
    evidence: evidenceRefs(pack),
    excludedMaterialIds: stats.excluded.map((x) => x.materialId),
    model: GAP_CONFIG.model,
  };

  const call = await callGemini(
    buildGapPrompt(pack, {
      scopeLabel: stats.scope.label,
      limitations: stats.limitations,
      abstractOnlyRefs: stats.abstractOnlyRefs,
    }),
    GAP_CONFIG
  );
  if (!call.ok) {
    if (call.error === "not-configured") {
      return {
        ok: false,
        stage: "precondition",
        message:
          "AI 분석 기능이 연결되어 있지 않습니다. 서버에 GEMINI_API_KEY 환경변수를 설정하면 사용할 수 있습니다.",
      };
    }
    return saveFailure(base, call.message);
  }

  const parsed = parseGapResponse(call.text);
  if (!parsed.ok) {
    return saveFailure(base, parsed.message);
  }

  const saved = await saveAnalysis({
    ...base,
    status: "completed",
    result: buildGapResult(pack, stats, parsed),
  });
  return saved.ok
    ? { ok: true, analysis: saved.analysis }
    : { ok: false, stage: "failed", message: saved.message };
}

// ── ⑤ 연구 질문·후속 연구 방향 ─────────────────────────────────

/** 연구 질문 전용 설정. 질문 3~5개 × 여러 항목이라 응답이 길어 출력 한도만 늘린다(ANALYSIS_CONFIG는 그대로). */
export const RQ_CONFIG: GeminiRequestConfig = { ...ANALYSIS_CONFIG, maxOutputTokens: 8192 };

/** 연구 질문 결과의 data에 넣는 형식 이름. 다른 분석 형식과 구분된다. */
export const RQ_RESULT_FORMAT = "research-question/v1";

/**
 * analyzed: 근거 있는 제안 / insufficient: AI가 도출할 수 없다고 했거나 남은 질문이 없음 /
 * ungrounded: AI는 내용을 냈지만 어디에도 유효한 근거 번호가 없어 앱이 근거 부족으로 처리
 */
export type RqVerdict = "analyzed" | "insufficient" | "ungrounded";

/** fact: 등록 자료에서 확인(유효한 번호 + 원문 대조된 인용문) / suggestion: AI 제안 / memo: 사용자 메모 기반 */
export type RqBasis = "fact" | "suggestion" | "memo";

export const RQ_BASIS_LABEL: Record<RqBasis, string> = {
  fact: "자료에서 확인",
  suggestion: "AI 제안",
  memo: "사용자 메모 기반",
};

/**
 * definitive: 학술적 의의·가능성을 확정적으로 표현 / overgeneralized: 등록 자료 범위를 넘어 학계 전체로 단정 /
 * method-no-limits: 연구 방법의 한계를 함께 제시하지 않음
 */
export type RqFlag = "definitive" | "overgeneralized" | "method-no-limits";

export const RQ_FLAG_LABEL: Record<RqFlag, string> = {
  definitive: "확정적 표현 주의",
  overgeneralized: "과도한 일반화 주의",
  "method-no-limits": "한계 미제시",
};

export interface RqClaimMeta {
  basis: RqBasis;
  needsReview: boolean; // 근거가 부족하거나 확인이 필요한 제안 → '추가 검토 필요'
  flags: RqFlag[];
}

export interface RqQuestionData {
  id: string; // Q1 …
  question: number; // result.claims 위치
  fields: Record<RqQuestionFieldKey, number[]>;
  methods: { name: string; fit: number; limits: number }[];
  needsReview: boolean; // 질문 자체가 근거 부족이거나, 자료에서 확인된 근거가 하나도 없음
}

export interface RqResultData {
  format: typeof RQ_RESULT_FORMAT;
  verdict: RqVerdict;
  scope: TrendScope;
  counts: GapResultData["counts"];
  fewMaterials: boolean;
  limitations: string[];
  abstractOnlyRefs: string[];
  excluded: GapResultData["excluded"];
  linkedGap: { id: string; title: string; used: boolean } | null; // 참고한 연구 공백 분석(근거 아님)
  sections: Record<RqSectionKey, number[]>;
  questions: RqQuestionData[];
  dropped: { kind: "question" | "direction"; text: string; reason: "duplicate" | "over-limit" }[];
  meta: RqClaimMeta[]; // result.claims와 같은 순서
}

interface ParsedRqQuestion {
  question: AiClaim;
  fields: Record<RqQuestionFieldKey, AiClaim[]>;
  methods: { name: string; fit: AiClaim; limits: AiClaim | null }[];
}

export type ParsedResearchQuestions =
  | {
      ok: true;
      analyzable: boolean;
      sections: Record<RqSectionKey, AiClaim[]>;
      questions: ParsedRqQuestion[];
      insufficientEvidence: string[];
    }
  | { ok: false; message: string };

/**
 * Gemini가 돌려준 글을 연구 질문 JSON으로 해석한다. 예외를 던지지 않는다.
 * - analyzable이 false거나 "제안하기 어렵다" 문구면 내용은 버리고 근거 부족 사유만 남긴다.
 * - 질문 문장이 없는 후보는 버리고, 빠진 항목은 "자료에서 확인할 수 없음"으로 채운다.
 * - 질문도 목록 항목도 하나 없으면 쓸 수 없는 응답으로 본다.
 */
export function parseResearchQuestionResponse(text: string): ParsedResearchQuestions {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  const root = data as Record<string, unknown>;
  const insufficientEvidence = stringList(root.insufficientEvidence);
  const emptySections = () =>
    Object.fromEntries(RQ_SECTION_KEYS.map((key) => [key, [notFoundClaim()]])) as Record<RqSectionKey, AiClaim[]>;

  const rawQuestions = Array.isArray(root.questions) ? root.questions : [];
  const questions: ParsedRqQuestion[] = [];
  for (const raw of rawQuestions) {
    if (!raw || typeof raw !== "object") continue;
    const q = raw as Record<string, unknown>;
    const question = toClaim(q.question);
    if (!question || question.text === NOT_FOUND_TEXT) continue;
    const fields = {} as Record<RqQuestionFieldKey, AiClaim[]>;
    for (const key of RQ_QUESTION_FIELD_KEYS) {
      const list = claimList(q[key]);
      fields[key] = list.length > 0 ? list : [notFoundClaim()];
    }
    const methods: ParsedRqQuestion["methods"] = [];
    for (const m of Array.isArray(q.methods) ? q.methods : []) {
      if (!m || typeof m !== "object") continue;
      const mm = m as Record<string, unknown>;
      const name = typeof mm.name === "string" ? mm.name.trim() : "";
      const fit = toClaim(mm.fit);
      if (!name && !fit) continue;
      methods.push({ name: name || "연구 방법", fit: fit ?? notFoundClaim(), limits: toClaim(mm.limits) });
    }
    questions.push({ question, fields, methods });
  }

  const insufficientPhrase = RQ_INSUFFICIENT_TEXT.replace(/\s/g, "");
  const saysInsufficient = [...claimList(root.coreTopics), ...questions.map((q) => q.question)].some(
    (c) => c.text.replace(/[.。\s]/g, "") === insufficientPhrase
  );
  if (root.analyzable === false || saysInsufficient) {
    return { ok: true, analyzable: false, sections: emptySections(), questions: [], insufficientEvidence };
  }

  let found = questions.length;
  const sections = {} as Record<RqSectionKey, AiClaim[]>;
  for (const key of RQ_SECTION_KEYS) {
    const list = claimList(root[key]);
    if (list.length > 0) found++;
    sections[key] = list.length > 0 ? list : [notFoundClaim()];
  }
  if (found === 0) {
    return { ok: false, message: INVALID_FORMAT_MESSAGE };
  }
  return { ok: true, analyzable: true, sections, questions, insufficientEvidence };
}

// 비교용 정규화: 근거 표기·문장부호·공백을 지우고 소문자로.
function normalizeQuestion(text: string): string {
  return text
    .normalize("NFC")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/[\s?？.。,，·!！"'“”‘’()（）]/g, "")
    .toLowerCase();
}

function bigrams(text: string): Set<string> {
  const chars = Array.from(text);
  const set = new Set<string>();
  for (let i = 0; i < chars.length - 1; i++) set.add(chars[i] + chars[i + 1]);
  return set;
}

/** 두 질문(또는 방향)이 사실상 같은지. 같은 문장, 한쪽이 다른 쪽을 포함, 글자 쌍 유사도 0.8 이상이면 중복. */
export function isDuplicateQuestion(a: string, b: string): boolean {
  const x = normalizeQuestion(a);
  const y = normalizeQuestion(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (Array.from(short).length >= 10 && long.includes(short)) return true;
  const bx = bigrams(x);
  const by = bigrams(y);
  if (bx.size === 0 || by.size === 0) return false;
  let common = 0;
  for (const g of bx) if (by.has(g)) common++;
  return (2 * common) / (bx.size + by.size) >= 0.8;
}

// 학술적 의의·연구 가능성을 확정적으로 단정하는 표현.
const DEFINITIVE_PATTERNS: RegExp[] = [
  /반드시|확실(히|하게|하다)|틀림없|분명(히|하다)|명백(히|하다)/,
  /획기적|혁신적|최초|완벽(히|하게|한)?/,
  /(입증|증명|규명|해결)(할 것이다|될 것이다|한다|된다)/,
  /(기여|공헌)할 것이다/,
];

/** 표현만 보고 확정적 표현·과도한 일반화를 찾는다(앱 규칙, AI 판단과 무관). */
export function detectRqFlags(text: string): RqFlag[] {
  const flags: RqFlag[] = [];
  if (DEFINITIVE_PATTERNS.some((re) => re.test(text))) flags.push("definitive");
  if (detectGapFlags(text).includes("overgeneralized")) flags.push("overgeneralized");
  return flags;
}

/** 앱이 계산한 범위 통계(AI 응답과 무관). */
export type RqStats = Omit<RqResultData, "format" | "verdict" | "sections" | "questions" | "dropped" | "meta">;

/**
 * 해석된 응답을 근거 검증까지 마친 저장용 결과로 만든다.
 * - 중복 질문·방향은 하나만 남기고, 5개를 넘으면 뒤의 것을 버린다(버린 내용은 dropped에 기록).
 * - 성격 판정: 배경·근거·핵심 주제는 유효한 번호와 원문 대조된 인용문이 있어야 '자료에서 확인', 그 밖은 'AI 제안'.
 * - 근거 번호가 없거나 확인이 필요하거나 확정적 표현·과도한 일반화·한계 미제시가 있으면 '추가 검토 필요'.
 */
export function buildResearchQuestionResult(
  pack: EvidencePack,
  stats: RqStats,
  parsed: Extract<ParsedResearchQuestions, { ok: true }>
): AiAnalysisResult {
  const claims: AiAnalysisResult["claims"] = [];
  const meta: RqClaimMeta[] = [];
  const insufficientEvidence = [...parsed.insufficientEvidence];
  const notes = new Set<string>();
  const dropped: RqResultData["dropped"] = [];

  const add = (input: AiClaim, nature: "source" | "suggestion", where: string, extraFlags: RqFlag[] = []) => {
    const claim = verifyClaim(pack, input);
    const isContent = claim.text !== NOT_FOUND_TEXT;
    const memoBased =
      MEMO_MARK.test(claim.text) ||
      (claim.quotes.length > 0 && claim.quotes.every((q) => q.status === "memo-only"));
    const verified = claim.sources.length > 0 && claim.quotes.some((q) => q.status === "verified");
    const basis: RqBasis = memoBased ? "memo" : nature === "source" && verified ? "fact" : "suggestion";
    const flags = isContent ? [...detectRqFlags(claim.text), ...extraFlags] : [];
    if (flags.length > 0 && claim.status === "supported") claim.status = "needs-check";
    if (memoBased && claim.status === "supported") claim.status = "needs-check";
    const needsReview =
      isContent &&
      (claim.sources.length === 0 ||
        claim.status !== "supported" ||
        flags.length > 0 ||
        (nature === "source" && basis !== "fact"));
    for (const flag of flags) {
      notes.add(
        flag === "definitive"
          ? `'${where}'에 학술적 의의나 연구 가능성을 확정적으로 단정하는 표현이 있어 확인이 필요합니다.`
          : flag === "overgeneralized"
            ? `'${where}'에 등록된 자료의 범위를 넘어 학계·분야 전체로 단정하는 표현이 있어 확인이 필요합니다.`
            : `'${where}'에 연구 방법의 한계가 함께 제시되지 않아 추가 검토가 필요합니다.`
      );
    }
    if (isContent && claim.sources.length === 0) {
      notes.add(`'${where}'에 확인 가능한 근거 자료 번호가 없어 '추가 검토 필요'로 표시했습니다.`);
    }
    meta.push({ basis, needsReview, flags });
    return claims.push(claim) - 1;
  };

  const sections = {} as Record<RqSectionKey, number[]>;
  sections.coreTopics = parsed.sections.coreTopics.map((c) => add(c, RQ_FIELD_NATURE.coreTopics, RQ_SECTIONS.coreTopics));

  // 중복 제거 → 개수 제한
  const kept: ParsedRqQuestion[] = [];
  for (const q of parsed.questions) {
    if (kept.some((k) => isDuplicateQuestion(k.question.text, q.question.text))) {
      dropped.push({ kind: "question", text: q.question.text, reason: "duplicate" });
    } else if (kept.length >= RQ_MAX_QUESTIONS) {
      dropped.push({ kind: "question", text: q.question.text, reason: "over-limit" });
    } else {
      kept.push(q);
    }
  }

  const questions: RqQuestionData[] = kept.map((q, i) => {
    const id = `Q${i + 1}`;
    const question = add(q.question, RQ_FIELD_NATURE.question, `${id} 연구 질문`);
    const fields = {} as Record<RqQuestionFieldKey, number[]>;
    for (const key of RQ_QUESTION_FIELD_KEYS) {
      fields[key] = q.fields[key].map((c) => add(c, RQ_FIELD_NATURE[key], `${id} ${RQ_QUESTION_FIELDS[key]}`));
    }
    const methods = q.methods.map((m) => ({
      name: m.name,
      fit: add(m.fit, RQ_FIELD_NATURE.methodFit, `${id} 연구 방법(${m.name})`, m.limits ? [] : ["method-no-limits"]),
      limits: add(m.limits ?? notFoundClaim(), RQ_FIELD_NATURE.methodLimits, `${id} 연구 방법(${m.name})의 한계`),
    }));
    const factEvidence = fields.evidence.some((idx) => meta[idx].basis === "fact");
    if (!factEvidence) {
      notes.add(`${id}는 자료에서 원문으로 확인된 근거가 없어 '추가 검토 필요'로 표시했습니다.`);
    }
    return { id, question, fields, methods, needsReview: meta[question].needsReview || !factEvidence };
  });

  // 후속 연구 방향: 중복 제거 → 개수 제한
  const directions: AiClaim[] = [];
  for (const d of parsed.sections.futureDirections) {
    if (d.text === NOT_FOUND_TEXT) {
      if (directions.length === 0) directions.push(d);
      continue;
    }
    if (directions.some((k) => isDuplicateQuestion(k.text, d.text))) {
      dropped.push({ kind: "direction", text: d.text, reason: "duplicate" });
    } else if (directions.filter((k) => k.text !== NOT_FOUND_TEXT).length >= RQ_MAX_DIRECTIONS) {
      dropped.push({ kind: "direction", text: d.text, reason: "over-limit" });
    } else {
      directions.push(d);
    }
  }
  const realDirections = directions.filter((d) => d.text !== NOT_FOUND_TEXT);
  sections.futureDirections = (realDirections.length > 0 ? realDirections : [notFoundClaim()]).map((c) =>
    add(c, RQ_FIELD_NATURE.futureDirections, RQ_SECTIONS.futureDirections)
  );
  sections.additionalNeeds = parsed.sections.additionalNeeds.map((c) =>
    add(c, RQ_FIELD_NATURE.additionalNeeds, RQ_SECTIONS.additionalNeeds)
  );

  const dupQ = dropped.filter((d) => d.kind === "question" && d.reason === "duplicate").length;
  const overQ = dropped.filter((d) => d.kind === "question" && d.reason === "over-limit").length;
  const dupD = dropped.filter((d) => d.kind === "direction" && d.reason === "duplicate").length;
  const overD = dropped.filter((d) => d.kind === "direction" && d.reason === "over-limit").length;
  if (dupQ > 0) notes.add(`서로 중복되는 연구 질문 ${dupQ}건은 하나만 남기고 제외했습니다.`);
  if (overQ > 0) notes.add(`연구 질문은 최대 ${RQ_MAX_QUESTIONS}개까지만 남기고 ${overQ}건을 제외했습니다.`);
  if (dupD > 0) notes.add(`서로 중복되는 후속 연구 방향 ${dupD}건은 하나만 남기고 제외했습니다.`);
  if (overD > 0) notes.add(`후속 연구 방향은 최대 ${RQ_MAX_DIRECTIONS}개까지만 남기고 ${overD}건을 제외했습니다.`);
  if (parsed.analyzable && questions.length > 0 && questions.length < RQ_MIN_QUESTIONS) {
    notes.add(`연구 질문 후보가 ${questions.length}개로, 요청한 ${RQ_MIN_QUESTIONS}~${RQ_MAX_QUESTIONS}개보다 적습니다.`);
  }
  if (parsed.analyzable && realDirections.length < RQ_MIN_DIRECTIONS) {
    notes.add(`후속 연구 방향이 ${realDirections.length}개로, 요청한 ${RQ_MIN_DIRECTIONS}~${RQ_MAX_DIRECTIONS}개보다 적습니다.`);
  }
  insufficientEvidence.push(...notes);

  const content = claims.filter((c) => c.text !== NOT_FOUND_TEXT);
  let verdict: RqVerdict = "analyzed";
  if (!parsed.analyzable || questions.length === 0 || content.length === 0) {
    verdict = "insufficient";
  } else if (!content.some((c) => c.sources.length > 0)) {
    verdict = "ungrounded";
    insufficientEvidence.unshift(`분석 내용에 확인 가능한 근거 자료 번호가 없어 ${RQ_INSUFFICIENT_TEXT}.`);
  }

  const data: RqResultData = { ...stats, format: RQ_RESULT_FORMAT, verdict, sections, questions, dropped, meta };
  return {
    summary:
      verdict === "analyzed"
        ? questions.map((q) => `${q.id}. ${claims[q.question].text}`).join(" ")
        : RQ_INSUFFICIENT_TEXT,
    claims,
    insufficientEvidence,
    data: data as unknown as Record<string, unknown>,
  };
}

export type RqStoredClaim = StoredClaim & { meta: RqClaimMeta };

/** 저장된 결과가 연구 질문 형식이면 앱 집계와 질문별 항목(성격 표시 포함)을 돌려준다(아니면 null). */
export function readResearchQuestionResult(result: AiAnalysisResult | null): {
  verdict: RqVerdict;
  data: RqResultData;
  sections: Record<RqSectionKey, { label: string; claims: RqStoredClaim[] }>;
  questions: {
    id: string;
    needsReview: boolean;
    question: RqStoredClaim | null;
    fields: Record<RqQuestionFieldKey, { label: string; claims: RqStoredClaim[] }>;
    methods: { name: string; fit: RqStoredClaim | null; limits: RqStoredClaim | null }[];
  }[];
  basisCounts: Record<RqBasis, number>;
  reviewCount: number;
} | null {
  const data = result?.data as Partial<RqResultData> | undefined;
  if (!result || data?.format !== RQ_RESULT_FORMAT || !data.sections || !Array.isArray(data.questions) || !data.scope) {
    return null;
  }
  const full = data as RqResultData;
  const metaList = Array.isArray(full.meta) ? full.meta : [];
  const one = (i: number | undefined): RqStoredClaim | null => {
    const claim = i === undefined ? undefined : result.claims[i];
    if (!claim) return null;
    return { ...claim, meta: metaList[i as number] ?? { basis: "suggestion", needsReview: true, flags: [] } };
  };
  const many = (list: number[] | undefined) =>
    (list ?? []).map(one).filter((c): c is RqStoredClaim => c !== null);

  const sections = {} as Record<RqSectionKey, { label: string; claims: RqStoredClaim[] }>;
  for (const key of RQ_SECTION_KEYS) sections[key] = { label: RQ_SECTIONS[key], claims: many(full.sections[key]) };
  const questions = full.questions.map((q) => ({
    id: q.id,
    needsReview: q.needsReview === true,
    question: one(q.question),
    fields: Object.fromEntries(
      RQ_QUESTION_FIELD_KEYS.map((key) => [key, { label: RQ_QUESTION_FIELDS[key], claims: many(q.fields?.[key]) }])
    ) as Record<RqQuestionFieldKey, { label: string; claims: RqStoredClaim[] }>,
    methods: (q.methods ?? []).map((m) => ({ name: m.name, fit: one(m.fit), limits: one(m.limits) })),
  }));

  const basisCounts: Record<RqBasis, number> = { fact: 0, suggestion: 0, memo: 0 };
  let reviewCount = 0;
  result.claims.forEach((claim, i) => {
    const m = metaList[i];
    if (!m || claim.text === NOT_FOUND_TEXT) return;
    basisCounts[m.basis]++;
    if (m.needsReview) reviewCount++;
  });
  return { verdict: full.verdict ?? "analyzed", data: full, sections, questions, basisCounts, reviewCount };
}

/** 앱이 판단할 수 있는 제안 제한 안내(자료 수·내용 범위, AI 응답과 무관). */
export function researchQuestionLimitations(input: {
  analyzedCount: number;
  abstractOnly: number;
  truncated: number;
  thinCount: number;
  limitExcludedCount: number;
}): string[] {
  const notes: string[] = [];
  if (input.analyzedCount < RQ_FEW_MATERIALS) {
    notes.push(
      `분석에 사용한 자료가 ${input.analyzedCount}건으로 적어 연구 질문의 근거가 제한적입니다. 제안은 참고용으로만 보세요.`
    );
  }
  if (input.abstractOnly > 0) {
    notes.push(`본문 발췌 없이 초록만 있는 자료가 ${input.abstractOnly}건입니다. 배경·근거가 초록 범위로 한정됩니다.`);
  }
  if (input.truncated > 0) {
    notes.push(`길이 제한으로 일부 내용만 분석에 넣은 자료가 ${input.truncated}건입니다.`);
  }
  if (input.thinCount > 0) {
    notes.push(`초록·본문 발췌가 부족한 자료 ${input.thinCount}건은 분석에서 제외했습니다.`);
  }
  if (input.limitExcludedCount > 0) {
    notes.push(`분석에 넘길 수 있는 자료 수·글자 수 제한으로 ${input.limitExcludedCount}건은 분석에서 제외했습니다.`);
  }
  return notes;
}

export interface ResearchQuestionRequest {
  projectId?: unknown;
  materialType?: unknown;
  gapAnalysisId?: unknown; // 참고할 연구 공백 분석(선택). 범위가 같을 때만 쓴다.
}

/**
 * 분석 범위의 자료로 근거 묶음과 앱 집계를 만들고, 연결한 연구 공백 분석이 있으면 참고 문구를 꺼낸다. AI를 부르지 않는다.
 * 근거 묶음은 evidence.ts의 제한(최대 30건·전체 길이)을 그대로 쓴다.
 */
export async function prepareResearchQuestionAnalysis(request: ResearchQuestionRequest): Promise<
  | { ok: true; pack: EvidencePack; stats: RqStats; scopeMaterials: ResearchMaterial[]; gapHints: string[] }
  | { ok: false; message: string }
> {
  const store = getStore();
  const projectId = typeof request.projectId === "string" ? request.projectId.trim() : "";
  const typeRaw = typeof request.materialType === "string" ? request.materialType.trim() : "";
  const project = projectId ? await store.getProject(projectId) : undefined;
  if (projectId && !project) {
    return { ok: false, message: "선택한 프로젝트를 찾을 수 없습니다. 화면을 새로고침한 뒤 다시 선택하세요." };
  }
  const materialType = typeRaw ? parseMaterialType(typeRaw) : null;
  if (typeRaw && !materialType) {
    return { ok: false, message: "알 수 없는 자료 유형입니다." };
  }

  const scopeMaterials = (await store.listAllMaterials()).filter(
    (m) => (!projectId || m.projectId === projectId) && (!materialType || m.materialType === materialType)
  );
  const label = [
    project ? `프로젝트 「${project.name}」` : "전체 연구 자료",
    materialType ? MATERIAL_TYPE_LABEL[materialType] : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (scopeMaterials.length === 0) {
    return { ok: false, message: `분석 범위(${label})에 연구 자료가 없습니다.` };
  }
  const analyzable = scopeMaterials.filter(hasAnalyzableContent);
  if (analyzable.length < RQ_MIN_ANALYZED) {
    return {
      ok: false,
      message: `연구 질문을 제안하려면 초록이나 본문 발췌가 있는 자료가 ${RQ_MIN_ANALYZED}건 이상 필요합니다. (현재 ${analyzable.length}건) ${RQ_INSUFFICIENT_TEXT}.`,
    };
  }

  const pack = buildEvidencePack(analyzable);
  const byId = new Map(scopeMaterials.map((m) => [m.id, m]));
  const excluded: RqStats["excluded"] = [
    ...scopeMaterials
      .filter((m) => !hasAnalyzableContent(m))
      .map((m) => ({ materialId: m.id, title: m.title, year: m.year ?? "", reason: "thin" as const })),
    ...pack.excluded.map((x) => ({
      materialId: x.materialId,
      title: x.title,
      year: byId.get(x.materialId)?.year ?? "",
      reason: x.reason,
    })),
  ];
  const thin = excluded.filter((x) => x.reason === "thin").length;
  const abstractOnlyRefs = pack.items.filter((item) => item.abstract.text && !item.excerpt.text).map((item) => item.ref);
  const truncated = pack.items.filter(
    (item) => item.abstract.truncated || item.excerpt.truncated || item.memo.truncated
  ).length;
  const limitations = researchQuestionLimitations({
    analyzedCount: pack.items.length,
    abstractOnly: abstractOnlyRefs.length,
    truncated,
    thinCount: thin,
    limitExcludedCount: excluded.length - thin,
  });

  // 연구 공백 분석 연결: 같은 범위의 완료된 gap 기록만 참고(AI 추론이며 근거로 쓰지 않음).
  let linkedGap: RqStats["linkedGap"] = null;
  const gapHints: string[] = [];
  const gapId = typeof request.gapAnalysisId === "string" ? request.gapAnalysisId.trim() : "";
  if (gapId) {
    const gapRecord = await getAnalysis(gapId);
    const gap = gapRecord?.kind === "gap" && gapRecord.status === "completed" ? readGapResult(gapRecord.result) : null;
    if (gapRecord && gap) {
      const sameScope =
        (gap.data.scope.projectId ?? "") === (project?.id ?? "") &&
        (gap.data.scope.materialType ?? "") === (materialType ?? "");
      const usable = sameScope && gap.verdict === "analyzed";
      if (usable) {
        // 공백 분석의 자료 번호는 이번 자료 묶음의 번호와 다를 수 있어, 원본 자료 id로 이번 번호를 다시 찾아 붙인다.
        const refByMaterial = new Map(pack.items.map((item) => [item.materialId, item.ref]));
        const gapRefToMaterial = new Map(gapRecord.evidence.map((e) => [e.ref, e.materialId]));
        // 본문에 적힌 공백 분석 번호(M3 등)도 이번 번호로 바꾸고, 이번 범위에 없는 자료면 그 표시를 뺀다.
        const remapText = (text: string) =>
          text
            .replace(/\[?\b(M\d+)\b\]?/g, (whole, ref: string) => {
              const current = refByMaterial.get(gapRefToMaterial.get(ref) ?? "");
              return current ? whole.replace(ref, current) : "";
            })
            .replace(/\s{2,}/g, " ")
            .trim();
        for (const key of ["gapCandidates", "underexplored"] as const) {
          for (const claim of gap.sections[key].claims) {
            const refs = [
              ...new Set(
                claim.sources.map((s) => refByMaterial.get(s.materialId)).filter((r): r is string => !!r)
              ),
            ];
            if (
              claim.text !== NOT_FOUND_TEXT &&
              refs.length > 0 &&
              claim.meta.flags.length === 0 &&
              claim.meta.basis !== "memo"
            ) {
              gapHints.push(`${remapText(claim.text)} (관련 자료: ${refs.join(", ")})`);
            }
          }
        }
        const gapIds = new Set(gapRecord.materialIds);
        const changed =
          gapIds.size !== scopeMaterials.length || scopeMaterials.some((m) => !gapIds.has(m.id));
        if (changed && gapHints.length > 0) {
          limitations.push(
            "연결한 연구 공백 분석 이후 범위의 자료가 바뀌었습니다. 공백 후보는 현재 자료와 다시 대조해 보세요."
          );
        }
      }
      linkedGap = { id: gapRecord.id, title: gapRecord.title, used: usable && gapHints.length > 0 };
      if (!linkedGap.used) {
        limitations.push(
          sameScope
            ? "연결한 연구 공백 분석에 참고할 만한 공백 후보가 없어 참고하지 않았습니다."
            : "연결한 연구 공백 분석의 범위가 이번 분석 범위와 달라 참고하지 않았습니다."
        );
      }
    }
  }

  const stats: RqStats = {
    scope: { projectId: project?.id ?? null, projectName: project?.name ?? null, materialType, label },
    counts: {
      scope: scopeMaterials.length,
      analyzed: pack.items.length,
      thin,
      limitExcluded: excluded.length - thin,
      abstractOnly: abstractOnlyRefs.length,
      truncated,
    },
    fewMaterials: pack.items.length < RQ_FEW_MATERIALS,
    limitations,
    abstractOnlyRefs,
    excluded,
    linkedGap,
  };
  return { ok: true, pack, stats, scopeMaterials, gapHints: gapHints.slice(0, 8) };
}

/**
 * ⑤ 연구 질문·후속 연구 방향 제안을 실행한다. 예외를 던지지 않는다.
 * - 범위에 자료가 없거나 초록·발췌가 있는 자료가 2건 미만이거나, 프로젝트·유형 값이 잘못됐거나, AI 키가 없을 때:
 *   AI를 부르지 않고(외부 요청 없이) 안내만 한다.
 * - 호출 오류·시간 초과·형식 오류: 실패 기록(research-question, failed)을 남긴다.
 * - 성공: 근거 검증·사실/제안 구분·중복 제거 결과와 앱 집계를 함께 완료 기록으로 저장한다.
 */
export async function runResearchQuestionAnalysis(request: ResearchQuestionRequest): Promise<AnalysisRunResult> {
  const prepared = await prepareResearchQuestionAnalysis(request);
  if (!prepared.ok) {
    return { ok: false, stage: "precondition", message: prepared.message };
  }
  const { pack, stats, scopeMaterials, gapHints } = prepared;

  const base = {
    kind: "research-question" as const,
    title: `연구 질문: ${stats.scope.label}`,
    request: stats.scope.label,
    projectId: stats.scope.projectId,
    materialIds: scopeMaterials.map((m) => m.id),
    evidence: evidenceRefs(pack),
    excludedMaterialIds: stats.excluded.map((x) => x.materialId),
    model: RQ_CONFIG.model,
  };

  const call = await callGemini(
    buildResearchQuestionPrompt(pack, {
      scopeLabel: stats.scope.label,
      limitations: stats.limitations,
      abstractOnlyRefs: stats.abstractOnlyRefs,
      gapHints,
    }),
    RQ_CONFIG
  );
  if (!call.ok) {
    if (call.error === "not-configured") {
      return {
        ok: false,
        stage: "precondition",
        message:
          "AI 분석 기능이 연결되어 있지 않습니다. 서버에 GEMINI_API_KEY 환경변수를 설정하면 사용할 수 있습니다.",
      };
    }
    return saveFailure(base, call.message);
  }

  const parsed = parseResearchQuestionResponse(call.text);
  if (!parsed.ok) {
    return saveFailure(base, parsed.message);
  }

  const saved = await saveAnalysis({
    ...base,
    status: "completed",
    result: buildResearchQuestionResult(pack, stats, parsed),
  });
  return saved.ok
    ? { ok: true, analysis: saved.analysis }
    : { ok: false, stage: "failed", message: saved.message };
}
