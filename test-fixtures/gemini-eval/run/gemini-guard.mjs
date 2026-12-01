// Gemini 호출 감시 장치(검증 전용). 앱 코드를 바꾸지 않고 서버 프로세스의 fetch를 감싼다.
// 사용: NODE_OPTIONS="--import=<이 파일의 file:// 경로>" 로 테스트 서버를 실행한다.
//
// - 모드(GEMINI_GUARD_MODE): "block"(기본) = Gemini로 가는 요청을 밖으로 보내지 않고 503을 돌려준다.
//                             "live" = 아래 제한 안에서만 실제로 보낸다.
// - 호출 상한(GEMINI_GUARD_MAX_CALLS, 기본 0): live에서 실제로 보낸 요청 수가 이 값에 이르면 더 보내지 않는다.
//   기록 파일을 기준으로 세므로 서버를 다시 켜도 누적된다.
// - 중복 방지: 같은 요청 본문을 120초(GEMINI_GUARD_DUP_WINDOW_MS) 안에 다시 보내면 막는다(앱 방어가 뚫릴 때의 예비 장치).
// - 기록(GEMINI_GUARD_LOG, 필수): 한 줄에 하나씩 JSON. 모델·상태·소요 시간·토큰 사용량(usageMetadata)·
//   finishReason만 남기고, API 키·요청 헤더·프롬프트·응답 본문은 남기지 않는다.
// - 자동 재시도는 하지 않는다(앱도 재시도하지 않음).
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const HOST = "generativelanguage.googleapis.com";
const MODE = process.env.GEMINI_GUARD_MODE === "live" ? "live" : "block";
const MAX_CALLS = Math.max(0, Number.parseInt(process.env.GEMINI_GUARD_MAX_CALLS ?? "0", 10) || 0);
const LOG = process.env.GEMINI_GUARD_LOG;
// 같은 요청 재전송 차단 시간(기본 120초). 0이면 이 차단을 끈다(앱 자체의 중복 방지만 시험할 때).
const DUP_WINDOW_MS = Math.max(0, Number.parseInt(process.env.GEMINI_GUARD_DUP_WINDOW_MS ?? "120000", 10) || 0);

if (!LOG) {
  throw new Error("gemini-guard: GEMINI_GUARD_LOG(기록 파일 경로)를 지정해야 합니다.");
}

const entries = () =>
  existsSync(LOG)
    ? readFileSync(LOG, "utf-8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
const write = (entry) => appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), mode: MODE, ...entry }) + "\n");
const synthetic = (status, message) =>
  new Response(JSON.stringify({ error: { code: status, message } }), {
    status,
    headers: { "content-type": "application/json" },
  });

const originalFetch = globalThis.fetch;

globalThis.fetch = async function guardedFetch(input, init) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url ?? "";
  if (!url.includes(HOST)) return originalFetch(input, init);

  const model = url.match(/models\/([^:/?]+)/)?.[1] ?? "unknown";
  const bodyText = typeof init?.body === "string" ? init.body : "";
  let request = {};
  try {
    const body = JSON.parse(bodyText);
    request = {
      promptChars:
        (body.contents?.[0]?.parts?.[0]?.text?.length ?? 0) + (body.systemInstruction?.parts?.[0]?.text?.length ?? 0),
      maxOutputTokens: body.generationConfig?.maxOutputTokens ?? null,
    };
  } catch {
    // 본문을 해석하지 못해도 호출 기록은 남긴다.
  }
  const hash = createHash("sha256").update(bodyText).digest("hex").slice(0, 16);
  const base = { model, requestHash: hash, ...request };

  if (MODE !== "live") {
    write({ event: "blocked", ...base });
    return synthetic(503, "gemini-guard: block 모드라 요청을 보내지 않았습니다.");
  }

  const past = entries();
  const now = Date.now();
  if (past.some((e) => e.event === "sent" && e.requestHash === hash && now - Date.parse(e.at) < DUP_WINDOW_MS)) {
    write({ event: "duplicate-blocked", ...base });
    return synthetic(429, "gemini-guard: 같은 요청을 짧은 시간 안에 다시 보내려 해 막았습니다.");
  }
  const sent = past.filter((e) => e.event === "sent").length;
  if (sent >= MAX_CALLS) {
    write({ event: "budget-blocked", sent, maxCalls: MAX_CALLS, ...base });
    return synthetic(429, `gemini-guard: 호출 상한(${MAX_CALLS}회)에 도달해 요청을 보내지 않았습니다.`);
  }

  write({ event: "sent", seq: sent + 1, maxCalls: MAX_CALLS, ...base });
  const started = Date.now();
  try {
    const res = await originalFetch(input, init);
    let usage = null;
    let finishReason = null;
    let modelVersion = null;
    try {
      const data = await res.clone().json();
      const u = data.usageMetadata ?? {};
      usage = {
        promptTokenCount: u.promptTokenCount ?? null,
        candidatesTokenCount: u.candidatesTokenCount ?? null,
        thoughtsTokenCount: u.thoughtsTokenCount ?? null,
        totalTokenCount: u.totalTokenCount ?? null,
      };
      finishReason = data.candidates?.[0]?.finishReason ?? null;
      modelVersion = data.modelVersion ?? null;
    } catch {
      // 본문이 JSON이 아니면 사용량 없이 상태만 기록
    }
    write({ event: "response", seq: sent + 1, requestHash: hash, status: res.status, ms: Date.now() - started, usage, finishReason, modelVersion });
    return res;
  } catch (err) {
    write({ event: "error", seq: sent + 1, requestHash: hash, ms: Date.now() - started, error: err?.name ?? "Error" });
    throw err;
  }
};
