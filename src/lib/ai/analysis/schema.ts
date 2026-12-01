import type {
  AiAnalysis,
  AiAnalysisEvidenceRef,
  AiAnalysisKind,
  AiAnalysisResult,
  AiAnalysisStatus,
} from "@/lib/types";

// AI 분석 기록의 이름표·검증·기본값 처리. 저장소와 history.ts가 함께 쓰는 순수 함수만 둔다.

export const AI_ANALYSIS_KIND_LABEL: Record<AiAnalysisKind, string> = {
  summary: "자료 요약",
  compare: "자료 비교",
  trend: "연구 동향",
  gap: "연구 공백",
  questions: "연구 질문 제안(이전 형식)", // 예약만 된 옛 종류. 새 기록은 research-question으로 만든다.
  "research-question": "연구 질문·후속 연구",
  qa: "연구 Q&A",
};

export const AI_ANALYSIS_STATUS_LABEL: Record<AiAnalysisStatus, string> = {
  pending: "대기 중",
  completed: "완료",
  failed: "실패",
};

export const AI_ANALYSIS_SCHEMA_VERSION = 1 as const;

// 날짜가 없거나 깨진 옛 기록도 정렬·표시가 되도록 쓰는 기준 시각.
const FALLBACK_DATE = "1970-01-01T00:00:00.000Z";

export function parseAnalysisKind(value: unknown): AiAnalysisKind | null {
  return typeof value === "string" && value in AI_ANALYSIS_KIND_LABEL
    ? (value as AiAnalysisKind)
    : null;
}

export function parseAnalysisStatus(value: unknown): AiAnalysisStatus | null {
  return typeof value === "string" && value in AI_ANALYSIS_STATUS_LABEL
    ? (value as AiAnalysisStatus)
    : null;
}

/** ISO 날짜 문자열로 해석되면 표준 형태로, 아니면 null. */
export function toIsoDate(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** 문자열만 남기고 공백 제거·중복 제거(순서 유지). */
export function cleanIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (id && !result.includes(id)) result.push(id);
  }
  return result;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function normalizeEvidence(value: unknown): AiAnalysisEvidenceRef[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((e): e is Record<string, unknown> => !!e && typeof e === "object")
    .map((e) => ({
      ref: asString(e.ref),
      materialId: asString(e.materialId),
      title: asString(e.title),
      authors: asString(e.authors),
      year: asString(e.year),
      truncated: e.truncated === true,
    }))
    .filter((e) => e.ref && e.materialId);
}

function normalizeResult(value: unknown): AiAnalysisResult | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  return {
    ...r, // 앞으로 추가될 필드는 그대로 둔다
    summary: asString(r.summary),
    claims: Array.isArray(r.claims) ? (r.claims as AiAnalysisResult["claims"]) : [],
    insufficientEvidence: Array.isArray(r.insufficientEvidence)
      ? r.insufficientEvidence.filter((x): x is string => typeof x === "string")
      : [],
    ...(r.data && typeof r.data === "object" ? { data: r.data as Record<string, unknown> } : {}),
  };
}

/**
 * db.json에서 읽은 분석 기록을 현재 형태로 맞춘다. 빠지거나 깨진 값은 안전한 기본값으로
 * 채우고, 알 수 없는 추가 필드는 그대로 둔다. id나 분석 종류가 없으면 쓸 수 없는 기록이라 null.
 * 반환값만 바뀌고 저장된 원본은 수정하지 않는다.
 */
export function normalizeAnalysis(raw: unknown): AiAnalysis | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id).trim();
  const kind = parseAnalysisKind(r.kind);
  if (!id || !kind) return null;

  const createdAt = toIsoDate(r.createdAt) ?? toIsoDate(r.updatedAt) ?? FALLBACK_DATE;
  const projectId = asString(r.projectId).trim();
  return {
    ...(r as object),
    id,
    schemaVersion: AI_ANALYSIS_SCHEMA_VERSION,
    kind,
    title: asString(r.title) || AI_ANALYSIS_KIND_LABEL[kind],
    request: asString(r.request),
    projectId: projectId || null,
    materialIds: cleanIdList(r.materialIds),
    status: parseAnalysisStatus(r.status) ?? (r.result ? "completed" : "pending"),
    result: normalizeResult(r.result),
    evidence: normalizeEvidence(r.evidence),
    excludedMaterialIds: cleanIdList(r.excludedMaterialIds),
    ...(typeof r.errorMessage === "string" ? { errorMessage: r.errorMessage } : {}),
    ...(typeof r.model === "string" ? { model: r.model } : {}),
    createdAt,
    updatedAt: toIsoDate(r.updatedAt) ?? createdAt,
  } as AiAnalysis;
}

/** 분석 제목이 비어 있을 때 쓰는 기본 제목. 예) "자료 비교 · 2026. 11. 5." */
export function defaultAnalysisTitle(kind: AiAnalysisKind, iso: string): string {
  const date = new Date(iso).toLocaleDateString("ko-KR");
  return `${AI_ANALYSIS_KIND_LABEL[kind]} · ${date}`;
}
