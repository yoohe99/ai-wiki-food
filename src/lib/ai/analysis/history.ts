import {
  cleanIdList,
  parseAnalysisKind,
  parseAnalysisStatus,
} from "@/lib/ai/analysis/schema";
import { getStore } from "@/lib/storage";
import { storeErrorMessage } from "@/lib/storage/supabaseStore";
import type {
  AiAnalysis,
  AiAnalysisKind,
  AiAnalysisUpdate,
  NewAiAnalysisInput,
} from "@/lib/types";

// AI 분석 기록 관리. 화면·서버 액션은 저장소를 직접 부르지 않고 이 함수들을 쓴다.
// 입력값을 검증·정리한 뒤 저장소에 넘기고, id·날짜는 저장소가 서버에서 만든다
// (입력으로 들어온 id·createdAt 등은 무시).

export const ANALYSIS_TITLE_MAX = 200;
export const ANALYSIS_REQUEST_MAX = 5000;
const ID_MAX = 200;

export type HistoryResult =
  | { ok: true; analysis: AiAnalysis }
  | { ok: false; message: string };

// 빈 문자열·너무 긴 값·문자열이 아닌 값은 id로 받지 않는다.
function cleanId(id: unknown): string | null {
  if (typeof id !== "string") return null;
  const trimmed = id.trim();
  return trimmed && trimmed.length <= ID_MAX ? trimmed : null;
}

function checkLengths(fields: { title?: string; request?: string }): string | null {
  if (fields.title !== undefined && fields.title.trim().length > ANALYSIS_TITLE_MAX) {
    return `분석 제목은 ${ANALYSIS_TITLE_MAX}자 이하로 입력하세요.`;
  }
  if (fields.request !== undefined && fields.request.trim().length > ANALYSIS_REQUEST_MAX) {
    return `질문·요청 내용은 ${ANALYSIS_REQUEST_MAX}자 이하로 입력하세요.`;
  }
  return null;
}

/** 새 분석 기록을 저장한다. 종류·상태가 올바르지 않으면 저장하지 않는다. */
export async function saveAnalysis(input: NewAiAnalysisInput): Promise<HistoryResult> {
  const kind = parseAnalysisKind(input.kind);
  if (!kind) {
    return { ok: false, message: "알 수 없는 분석 종류입니다." };
  }
  if (input.status !== undefined && !parseAnalysisStatus(input.status)) {
    return { ok: false, message: "알 수 없는 분석 상태입니다." };
  }
  if (typeof input.request !== "string") {
    return { ok: false, message: "질문·요청 내용이 올바르지 않습니다." };
  }
  const lengthError = checkLengths(input);
  if (lengthError) {
    return { ok: false, message: lengthError };
  }

  let analysis;
  try {
    analysis = await getStore().createAiAnalysis({
    kind,
    request: input.request,
    title: input.title,
    projectId: cleanId(input.projectId),
    materialIds: cleanIdList(input.materialIds),
    status: input.status,
    result: input.result,
    evidence: input.evidence,
    excludedMaterialIds: input.excludedMaterialIds,
    errorMessage: input.errorMessage,
    model: input.model,
    });
  } catch (err) {
    const message = storeErrorMessage(err);
    if (message) return { ok: false, message };
    throw err;
  }
  return { ok: true, analysis };
}

/** 분석 기록 목록(최근 생성순). 프로젝트·종류로 거를 수 있다. */
export async function listAnalyses(
  filter: { projectId?: string; kind?: AiAnalysisKind } = {}
): Promise<AiAnalysis[]> {
  const all = await getStore().listAiAnalyses();
  return all.filter(
    (a) =>
      (filter.projectId === undefined || a.projectId === filter.projectId) &&
      (filter.kind === undefined || a.kind === filter.kind)
  );
}

/** 분석 기록 한 건. 잘못된 id나 없는 기록이면 undefined. */
export async function getAnalysis(id: unknown): Promise<AiAnalysis | undefined> {
  const cleaned = cleanId(id);
  return cleaned ? getStore().getAiAnalysis(cleaned) : undefined;
}

/** 분석 기록을 고친다(제목·요청·상태·결과 등). id·종류·생성일은 바뀌지 않는다. */
export async function updateAnalysis(
  id: unknown,
  patch: AiAnalysisUpdate
): Promise<HistoryResult> {
  const cleaned = cleanId(id);
  if (!cleaned) {
    return { ok: false, message: "분석 기록을 찾을 수 없습니다." };
  }
  if (patch.status !== undefined && !parseAnalysisStatus(patch.status)) {
    return { ok: false, message: "알 수 없는 분석 상태입니다." };
  }
  const lengthError = checkLengths(patch);
  if (lengthError) {
    return { ok: false, message: lengthError };
  }

  let updated;
  try {
    updated = await getStore().updateAiAnalysis(cleaned, patch);
  } catch (err) {
    const message = storeErrorMessage(err);
    if (message) return { ok: false, message };
    throw err;
  }
  return updated
    ? { ok: true, analysis: updated }
    : { ok: false, message: "분석 기록을 찾을 수 없습니다." };
}

/** 분석 기록을 지운다(보관 파일을 먼저 남김). 지웠으면 true, 없는 기록이면 false. */
export async function deleteAnalysis(id: unknown): Promise<boolean> {
  const cleaned = cleanId(id);
  if (!cleaned) return false;
  return (await getStore().deleteAiAnalysis(cleaned)) !== undefined;
}
