import type { AnalysisRunResult } from "@/lib/ai/analysis/service";

// 같은 분석 요청의 중복 실행 방지(서버 전용). 빠른 연속 클릭이나 대기 중이던 재전송이
// Gemini를 여러 번 부르거나 실패 기록을 추가로 남기지 않게 한다.
// - 같은 요청이 실행 중이면 새로 실행하지 않는다.
// - 같은 요청이 방금(RECENT_MS 안에) 끝났어도 새로 실행하지 않는다. 실패 직후 자동으로
//   이어지는 재전송을 막기 위한 것이며, 사용자가 잠시 뒤 다시 누르면 정상 실행된다.
// - 요청 키에 분석 종류가 들어가므로 종류가 다른 요청끼리는 서로 막지 않는다.
// 이 앱은 서버 프로세스 하나로 동작하므로 프로세스 메모리로 충분하다.

export const DUPLICATE_RECENT_MS = 3_000;

const running = new Set<string>();
const finishedAt = new Map<string, number>();

// 결과 형태는 기본이 AI 분석 결과이고, 자료 기반 글쓰기처럼 다른 결과를 쓰는 기능은 형태를 지정한다.
export type ExclusiveRun<T = AnalysisRunResult> =
  | { duplicate: true }
  | { duplicate: false; result: T };

/** 요청 키 만들기. 순서가 의미 없는 목록(자료 id 등)은 정렬해서 같은 요청을 같은 키로 만든다. */
export function analysisRequestKey(kind: string, parts: Record<string, string | string[]>): string {
  const normalized = Object.keys(parts)
    .sort()
    .map((name) => {
      const value = parts[name];
      return [name, Array.isArray(value) ? [...value].map((v) => v.trim()).sort() : value.trim()];
    });
  return `${kind}:${JSON.stringify(normalized)}`;
}

/** 같은 키의 요청이 실행 중이거나 방금 끝났으면 실행하지 않고 duplicate를 돌려준다. */
export async function runExclusive<T = AnalysisRunResult>(
  key: string,
  run: () => Promise<T>,
  now: () => number = Date.now
): Promise<ExclusiveRun<T>> {
  const last = finishedAt.get(key);
  if (running.has(key) || (last !== undefined && now() - last < DUPLICATE_RECENT_MS)) {
    return { duplicate: true };
  }
  running.add(key);
  try {
    return { duplicate: false, result: await run() };
  } finally {
    running.delete(key);
    finishedAt.set(key, now());
    // 오래된 완료 기록은 정리해 메모리가 계속 늘지 않게 한다.
    for (const [k, t] of finishedAt) {
      if (now() - t >= DUPLICATE_RECENT_MS) finishedAt.delete(k);
    }
  }
}
