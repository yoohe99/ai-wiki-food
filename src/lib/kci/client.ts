import { isReadOnlyDemo } from "@/lib/demoMode";
import {
  buildKciSearchParams,
  KCI_ENDPOINT,
  parseKciArticleXml,
  type KciArticle,
  type KciSearchQuery,
} from "@/lib/kci/articleSearch";

// KCI Open API 호출(서버 전용). 인증키는 서버 환경변수 KCI_API_KEY에서만 읽고,
// 요청 주소에만 넣는다. 결과·오류 메시지·로그 어디에도 키나 요청 주소를 넣지 않는다.

export const KCI_TIMEOUT_MS = 15_000;

/** KCI 검색을 쓸 수 있는지(키가 설정되어 있는지)만 알려 준다. 키 값은 돌려주지 않는다. */
export function isKciConfigured(): boolean {
  if (isReadOnlyDemo()) return false; // 시연판에서는 KCI를 호출하지 않는다
  return !!process.env.KCI_API_KEY;
}

export type KciSearchResult =
  | { ok: true; total: number; articles: KciArticle[] }
  | {
      ok: false;
      error: "not-configured" | "http" | "timeout" | "network" | "api-error" | "parse-error";
      message: string;
    };

/** KCI 논문 검색을 한 번 호출한다. 예외를 던지지 않는다. 키가 없으면 외부 요청을 보내지 않는다. */
export async function searchKciArticles(query: KciSearchQuery): Promise<KciSearchResult> {
  if (typeof window !== "undefined") {
    throw new Error("searchKciArticles는 서버에서만 사용할 수 있습니다.");
  }
  const key = isReadOnlyDemo() ? undefined : process.env.KCI_API_KEY;
  if (!key) {
    return {
      ok: false,
      error: "not-configured",
      message: "KCI 검색 기능이 연결되어 있지 않습니다. 서버에 KCI_API_KEY 환경변수를 설정하면 사용할 수 있습니다.",
    };
  }

  const params = buildKciSearchParams(query);
  params.set("key", key);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), KCI_TIMEOUT_MS);
  try {
    const res = await fetch(`${KCI_ENDPOINT}?${params.toString()}`, {
      method: "GET",
      headers: { accept: "application/xml, text/xml, */*" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        ok: false,
        error: "http",
        message: `KCI 서버가 요청을 처리하지 못했습니다(상태 코드 ${res.status}). 잠시 후 다시 시도하세요.`,
      };
    }
    const parsed = parseKciArticleXml(await res.text());
    if (!parsed.ok) {
      return {
        ok: false,
        error: parsed.kind,
        message: parsed.kind === "api-error" ? `KCI 오류: ${parsed.message}` : parsed.message,
      };
    }
    return parsed;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, error: "timeout", message: "KCI 응답이 너무 오래 걸려 요청을 중단했습니다. 잠시 후 다시 시도하세요." };
    }
    // 오류 내용에 요청 주소(인증키 포함)가 들어갈 수 있으므로 그대로 보여 주지 않는다.
    return { ok: false, error: "network", message: "KCI 서버에 연결하지 못했습니다. 네트워크 상태를 확인하세요." };
  } finally {
    clearTimeout(timer);
  }
}
