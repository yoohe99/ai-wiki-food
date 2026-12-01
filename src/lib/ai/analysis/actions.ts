"use server";

import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getActionDenial } from "@/lib/auth/dal";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { storeErrorMessage } from "@/lib/storage/supabaseStore";
import { deleteAnalysis } from "@/lib/ai/analysis/history";
import { analysisRequestKey, runExclusive } from "@/lib/ai/analysis/requestGuard";
import {
  runGapAnalysis,
  runMaterialCompare,
  runMaterialSummary,
  runResearchQa,
  runResearchQuestionAnalysis,
  runTrendAnalysis,
} from "@/lib/ai/analysis/service";

// AI 분석 화면의 서버 액션. Gemini 호출은 서버에서만 일어나고, 브라우저에는 결과만 돌아간다.

export interface RunAnalysisActionState {
  status: "idle" | "error";
  message: string;
  failedAnalysisId?: string; // 실패 기록이 남았으면 그 id(기록 목록에서 확인 가능)
}

/** ① 개별 자료 요약 실행. 성공하면 저장된 결과를 여는 주소로 이동한다. */
export async function runMaterialSummaryAction(
  prevState: RunAnalysisActionState,
  formData: FormData
): Promise<RunAnalysisActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("ai");
  if (authDenied) return { status: "error", message: authDenied };
  const materialId = String(formData.get("materialId") ?? "");
  // 같은 요청이 실행 중이거나 방금 끝났으면 다시 실행하지 않고 화면 상태를 그대로 둔다(호출·기록 없음).
  const run = await runExclusive(analysisRequestKey("summary", { materialId }), () =>
    runMaterialSummary(materialId)
  );
  if (run.duplicate) return prevState;
  const result = run.result;

  revalidatePath("/analysis");
  if (result.ok) {
    redirect(
      `/analysis?open=${encodeURIComponent(result.analysis.id)}&material=${encodeURIComponent(materialId)}`
    );
  }
  return {
    status: "error",
    message: result.message,
    failedAnalysisId: result.analysisId,
  };
}

/** ⑥ 연구 Q&A 실행. 성공하면(근거 부족 판정 포함) 저장된 답변을 여는 주소로 이동한다. */
export async function runResearchQaAction(
  prevState: RunAnalysisActionState,
  formData: FormData
): Promise<RunAnalysisActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("ai");
  if (authDenied) return { status: "error", message: authDenied };
  const input = {
    question: String(formData.get("question") ?? ""),
    materialIds: formData.getAll("materialIds").map(String),
    projectId: String(formData.get("projectId") ?? ""),
  };
  const run = await runExclusive(analysisRequestKey("qa", input), () => runResearchQa(input));
  if (run.duplicate) return prevState;
  const result = run.result;

  revalidatePath("/analysis");
  if (result.ok) {
    redirect(`/analysis?open=${encodeURIComponent(result.analysis.id)}#analysis-result`);
  }
  return {
    status: "error",
    message: result.message,
    failedAnalysisId: result.analysisId,
  };
}

/** ② 자료 비교 실행. 성공하면(근거 부족 판정 포함) 저장된 비교 결과를 여는 주소로 이동한다. */
export async function runMaterialCompareAction(
  prevState: RunAnalysisActionState,
  formData: FormData
): Promise<RunAnalysisActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("ai");
  if (authDenied) return { status: "error", message: authDenied };
  const input = {
    materialIds: formData.getAll("materialIds").map(String),
    projectId: String(formData.get("projectId") ?? ""),
  };
  const run = await runExclusive(analysisRequestKey("compare", input), () => runMaterialCompare(input));
  if (run.duplicate) return prevState;
  const result = run.result;

  revalidatePath("/analysis");
  if (result.ok) {
    redirect(`/analysis?open=${encodeURIComponent(result.analysis.id)}#analysis-result`);
  }
  return {
    status: "error",
    message: result.message,
    failedAnalysisId: result.analysisId,
  };
}

/** ③ 연구 동향 분석 실행. 성공하면(근거 부족 판정 포함) 저장된 분석을 여는 주소로 이동한다. */
export async function runTrendAnalysisAction(
  prevState: RunAnalysisActionState,
  formData: FormData
): Promise<RunAnalysisActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("ai");
  if (authDenied) return { status: "error", message: authDenied };
  const input = {
    projectId: String(formData.get("projectId") ?? ""),
    materialType: String(formData.get("materialType") ?? ""),
  };
  const run = await runExclusive(analysisRequestKey("trend", input), () => runTrendAnalysis(input));
  if (run.duplicate) return prevState;
  const result = run.result;

  revalidatePath("/analysis");
  if (result.ok) {
    redirect(`/analysis?open=${encodeURIComponent(result.analysis.id)}#analysis-result`);
  }
  return {
    status: "error",
    message: result.message,
    failedAnalysisId: result.analysisId,
  };
}

/** ④ 연구 공백 분석 실행. 성공하면(근거 부족 판정 포함) 저장된 분석을 여는 주소로 이동한다. */
export async function runGapAnalysisAction(
  prevState: RunAnalysisActionState,
  formData: FormData
): Promise<RunAnalysisActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("ai");
  if (authDenied) return { status: "error", message: authDenied };
  const input = {
    projectId: String(formData.get("projectId") ?? ""),
    materialType: String(formData.get("materialType") ?? ""),
  };
  const run = await runExclusive(analysisRequestKey("gap", input), () => runGapAnalysis(input));
  if (run.duplicate) return prevState;
  const result = run.result;

  revalidatePath("/analysis");
  if (result.ok) {
    redirect(`/analysis?open=${encodeURIComponent(result.analysis.id)}#analysis-result`);
  }
  return {
    status: "error",
    message: result.message,
    failedAnalysisId: result.analysisId,
  };
}

/** ⑤ 연구 질문·후속 연구 방향 제안 실행. 성공하면(근거 부족 판정 포함) 저장된 분석을 여는 주소로 이동한다. */
export async function runResearchQuestionAction(
  prevState: RunAnalysisActionState,
  formData: FormData
): Promise<RunAnalysisActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("ai");
  if (authDenied) return { status: "error", message: authDenied };
  const input = {
    projectId: String(formData.get("projectId") ?? ""),
    materialType: String(formData.get("materialType") ?? ""),
    gapAnalysisId: String(formData.get("gapAnalysisId") ?? ""),
  };
  const run = await runExclusive(analysisRequestKey("research-question", input), () =>
    runResearchQuestionAnalysis(input)
  );
  if (run.duplicate) return prevState;
  const result = run.result;

  revalidatePath("/analysis");
  if (result.ok) {
    redirect(`/analysis?open=${encodeURIComponent(result.analysis.id)}#analysis-result`);
  }
  return {
    status: "error",
    message: result.message,
    failedAnalysisId: result.analysisId,
  };
}

/** 분석 기록 삭제(보관 파일을 먼저 남김). */
export async function deleteAnalysisAction(analysisId: string) {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) redirect("/analysis?notice=read-only");
  if (await getActionDenial("personal")) redirect("/forbidden");
  let failed = false;
  try {
    await deleteAnalysis(analysisId);
  } catch (err) {
    if (!storeErrorMessage(err)) throw err;
    failed = true;
  }
  if (failed) redirect("/analysis?notice=store-write-failed");
  revalidatePath("/analysis");
  redirect("/analysis?notice=analysis-deleted");
}
