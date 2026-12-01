import { buildEvidencePack } from "@/lib/ai/analysis/evidence";
import { analysisRequestKey, runExclusive } from "@/lib/ai/analysis/requestGuard";
import { hasAnalyzableContent } from "@/lib/ai/analysis/service";
import {
  buildGroundedResult,
  callGroundedGemini,
  parseGroundedResponse,
  type GroundedPromptInput,
} from "@/lib/ai/writing/grounded";
import {
  GROUNDED_DIRECTION_MAX,
  GROUNDED_LENGTHS,
  GROUNDED_MAX_MATERIALS,
  GROUNDED_TOPIC_MAX,
  GROUNDED_WRITING_TYPES,
  type GroundedDraftResult,
  type GroundedLength,
  type GroundedWritingType,
} from "@/lib/ai/writing/groundedTypes";
import { getStore } from "@/lib/storage";
import type { ResearchMaterial } from "@/lib/types";

// 자료 기반 AI 글쓰기 실행(서버 전용). 입력 확인 → 근거 묶음 → Gemini 호출 → 해석 → 문장별 검증.
// 결과는 저장하지 않는다(기존 글쓰기처럼 화면에만 보여 준다). 저장소는 읽기만 한다.

export interface GroundedDraftRequest {
  topic: unknown;
  direction?: unknown;
  writingType: unknown;
  length: unknown;
  materialIds: unknown;
}

/**
 * precondition: AI를 부르기 전에 멈춤(외부 요청 없음) / not-configured: 키가 없어 부르지 않음 /
 * failed: 호출·해석 실패 / duplicate: 같은 요청이 처리 중이거나 방금 끝남 / ok: 성공
 */
export type GroundedDraftRun =
  | { ok: true; result: GroundedDraftResult }
  | { ok: false; stage: "precondition" | "not-configured" | "failed" | "duplicate"; message: string };

function cleanIds(value: unknown): string[] {
  const ids: string[] = [];
  for (const id of Array.isArray(value) ? value : []) {
    if (typeof id === "string" && id.trim() && !ids.includes(id.trim())) ids.push(id.trim());
  }
  return ids;
}

type Prepared =
  | { ok: true; input: GroundedPromptInput; ids: string[] }
  | { ok: false; message: string };

/** 입력값을 확인하고 정리한다(저장소·외부 호출 없음). */
export function prepareGroundedInput(request: GroundedDraftRequest): Prepared {
  const topic = typeof request.topic === "string" ? request.topic.trim() : "";
  const direction = typeof request.direction === "string" ? request.direction.trim() : "";
  if (!topic) return { ok: false, message: "글의 주제를 입력하세요." };
  if (Array.from(topic).length > GROUNDED_TOPIC_MAX) {
    return { ok: false, message: `글의 주제는 ${GROUNDED_TOPIC_MAX}자 이하로 입력하세요.` };
  }
  if (Array.from(direction).length > GROUNDED_DIRECTION_MAX) {
    return { ok: false, message: `핵심 주장 및 작성 방향은 ${GROUNDED_DIRECTION_MAX}자 이하로 입력하세요.` };
  }
  if (typeof request.writingType !== "string" || !(request.writingType in GROUNDED_WRITING_TYPES)) {
    return { ok: false, message: "글의 유형을 선택하세요." };
  }
  if (typeof request.length !== "string" || !(request.length in GROUNDED_LENGTHS)) {
    return { ok: false, message: "원하는 분량을 선택하세요." };
  }
  const ids = cleanIds(request.materialIds);
  if (ids.length === 0) {
    return { ok: false, message: "근거로 쓸 연구 자료를 1건 이상 선택하세요." };
  }
  if (ids.length > GROUNDED_MAX_MATERIALS) {
    return {
      ok: false,
      message: `자료는 최대 ${GROUNDED_MAX_MATERIALS}건까지 선택할 수 있습니다. (현재 ${ids.length}건)`,
    };
  }
  return {
    ok: true,
    ids,
    input: {
      topic,
      direction,
      writingType: request.writingType as GroundedWritingType,
      length: request.length as GroundedLength,
    },
  };
}

async function runOnce(input: GroundedPromptInput, ids: string[]): Promise<GroundedDraftRun> {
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

  // 선택한 순서대로 M1, M2 … 번호가 붙는다.
  const pack = buildEvidencePack(materials);
  if (pack.isEmpty) {
    return { ok: false, stage: "precondition", message: "근거 자료를 준비하지 못했습니다." };
  }

  const call = await callGroundedGemini(pack, input);
  if (!call.ok) {
    if (call.error === "not-configured") {
      return {
        ok: false,
        stage: "not-configured",
        message:
          "AI 글쓰기 기능이 연결되어 있지 않습니다. 서버에 GEMINI_API_KEY 환경변수를 설정하면 사용할 수 있습니다.",
      };
    }
    return { ok: false, stage: "failed", message: call.message };
  }

  const parsed = parseGroundedResponse(call.text);
  if (!parsed.ok) return { ok: false, stage: "failed", message: parsed.message };

  const result = buildGroundedResult(
    {
      pack,
      materials: new Map(materials.map((m) => [m.id, m])),
      userText: `${input.topic}\n${input.direction}`,
    },
    input,
    parsed
  );
  return { ok: true, result };
}

/**
 * 자료 기반 글을 생성한다. 예외를 던지지 않는다.
 * 같은 요청(주제·방향·유형·분량·자료 묶음)이 처리 중이거나 방금 끝났으면 다시 부르지 않는다.
 */
export async function runGroundedDraft(request: GroundedDraftRequest): Promise<GroundedDraftRun> {
  const prepared = prepareGroundedInput(request);
  if (!prepared.ok) return { ok: false, stage: "precondition", message: prepared.message };
  const { input, ids } = prepared;

  const key = analysisRequestKey("grounded-draft", {
    topic: input.topic,
    direction: input.direction,
    writingType: input.writingType,
    length: input.length,
    // 순서가 번호(M1, M2 …)를 바꾸므로 정렬하지 않도록 하나의 문자열로 넘긴다.
    materialIds: ids.join("\u0000"),
  });
  const run = await runExclusive<GroundedDraftRun>(key, () => runOnce(input, ids));
  if (run.duplicate) {
    return {
      ok: false,
      stage: "duplicate",
      message: "같은 요청을 이미 처리했거나 처리하고 있습니다. 잠시 후 다시 시도하세요.",
    };
  }
  return run.result;
}
