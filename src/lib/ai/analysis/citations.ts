import type { EvidenceItem, EvidencePack } from "@/lib/ai/analysis/evidence";

// AI 응답의 근거를 검증한다.
// - AI가 든 자료 번호가 이번에 실제로 넘긴 번호인지 확인하고, 아니면 "근거 확인 불가"로 표시한다.
// - 근거 자료의 제목·저자는 AI 응답이 아니라 원본 자료(근거 묶음)에서 가져온다.
// - AI가 인용한 문장이 실제 초록·발췌에 있는지 확인하고, 없으면 "확인 필요"로 표시한다.
// - 번호·인용문이 맞아도 AI의 해석이 옳다는 뜻은 아니다(interpretationVerified는 항상 false).

export const CITATION_DISCLAIMER =
  "근거 번호와 인용문이 확인되더라도, 그 자료에 대한 AI의 해석·요약이 정확하다는 뜻은 아닙니다. 중요한 내용은 원문과 직접 대조하세요.";

// 이보다 짧은 인용문은 어디에나 있을 수 있어 일치해도 근거로 인정하지 않는다.
export const MIN_QUOTE_CHARS = 8;

/** AI가 돌려줄 주장 한 개(나중 단계에서 JSON 응답으로 받는 형태). */
export interface AiClaim {
  text: string;
  refs?: string[]; // ["M1", "M3"]; 없으면 text 안의 [M1] 표기에서 찾는다
  quotes?: { ref: string; quote: string }[];
}

export interface CitedSource {
  ref: string;
  materialId: string;
  title: string; // 원본 자료에서 가져옴
  authors: string; // 원본 자료에서 가져옴
  year: string;
}

export type QuoteStatus =
  | "verified" // 초록·발췌에서 찾음
  | "not-found" // 초록·발췌에 없음 → 확인 필요
  | "memo-only" // 사용자 메모에만 있음 → 자료 근거 아님
  | "too-short" // 너무 짧아 판단 불가 → 확인 필요
  | "invalid-ref"; // 넘기지 않은 번호를 근거로 듦

export interface QuoteCheck {
  ref: string;
  quote: string;
  status: QuoteStatus;
  foundIn?: "abstract" | "excerpt";
}

export type ClaimEvidenceStatus =
  | "supported" // 유효한 번호가 있고 인용문 문제 없음(해석 정확성은 별개)
  | "needs-check" // 유효한 번호는 있으나 인용문 일부가 확인되지 않음
  | "unverifiable" // 넘기지 않은 번호만 있음 → 근거 확인 불가
  | "no-evidence"; // 근거 번호가 아예 없음 → 근거 부족

export interface VerifiedClaim {
  text: string;
  sources: CitedSource[];
  invalidRefs: string[];
  quotes: QuoteCheck[];
  status: ClaimEvidenceStatus;
  interpretationVerified: false;
}

export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  verified: "원문 확인됨",
  "not-found": "확인 필요",
  "memo-only": "확인 필요 (사용자 메모의 문장)",
  "too-short": "확인 필요 (인용문이 너무 짧음)",
  "invalid-ref": "근거 확인 불가",
};

export const CLAIM_STATUS_LABEL: Record<ClaimEvidenceStatus, string> = {
  supported: "근거 자료 있음",
  "needs-check": "확인 필요",
  unverifiable: "근거 확인 불가",
  "no-evidence": "근거 부족",
};

/** "M1", "m1", "[M1]", " M01 " → "M1". 형식이 아니면 null. */
export function normalizeRef(value: string): string | null {
  const match = /^\s*\[?\s*M\s*0*(\d+)\s*\]?\s*$/i.exec(value);
  return match && Number(match[1]) > 0 ? `M${Number(match[1])}` : null;
}

/** 본문 속 [M1], [M1, M3], [M2][M4] 표기에서 번호를 순서대로(중복 없이)뽑는다. */
export function extractRefs(text: string): string[] {
  const refs: string[] = [];
  for (const group of text.matchAll(/\[([^\]]*)\]/g)) {
    const parts = group[1].split(/[,，、]/).map(normalizeRef);
    if (parts.length === 0 || parts.some((p) => p === null)) continue;
    for (const ref of parts as string[]) {
      if (!refs.includes(ref)) refs.push(ref);
    }
  }
  return refs;
}

// 인용문 비교용 정규화: 공백·줄바꿈 통일, 따옴표·말줄임표 차이 무시, 대소문자 무시.
function normalizeForMatch(value: string): string {
  return value
    .normalize("NFC")
    .replace(/[“”„‟"'‘’`「」『』]/g, "")
    .replace(/…|\.{3}/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function findItem(pack: EvidencePack, ref: string): EvidenceItem | undefined {
  return pack.items.find((item) => item.ref === ref);
}

/** 번호를 원본 자료 정보로 바꾼다. 넘기지 않은 번호면 null. */
export function resolveRef(pack: EvidencePack, ref: string): CitedSource | null {
  const normalized = normalizeRef(ref);
  const item = normalized ? findItem(pack, normalized) : undefined;
  if (!item) return null;
  return {
    ref: item.ref,
    materialId: item.materialId,
    title: item.title,
    authors: item.authors,
    year: item.year,
  };
}

/** AI가 인용한 문장이 그 자료의 초록·발췌(AI에 실제로 넘긴 부분)에 있는지 확인한다. */
export function verifyQuote(pack: EvidencePack, ref: string, quote: string): QuoteCheck {
  const normalizedRef = normalizeRef(ref) ?? ref;
  const item = findItem(pack, normalizedRef);
  if (!item) return { ref: normalizedRef, quote, status: "invalid-ref" };

  const needle = normalizeForMatch(quote);
  if (Array.from(needle).length < MIN_QUOTE_CHARS) {
    return { ref: normalizedRef, quote, status: "too-short" };
  }
  if (normalizeForMatch(item.abstract.text).includes(needle)) {
    return { ref: normalizedRef, quote, status: "verified", foundIn: "abstract" };
  }
  if (normalizeForMatch(item.excerpt.text).includes(needle)) {
    return { ref: normalizedRef, quote, status: "verified", foundIn: "excerpt" };
  }
  if (normalizeForMatch(item.memo.text).includes(needle)) {
    return { ref: normalizedRef, quote, status: "memo-only" };
  }
  return { ref: normalizedRef, quote, status: "not-found" };
}

/** 주장 하나의 근거 번호·인용문을 검증한다. */
export function verifyClaim(pack: EvidencePack, claim: AiClaim): VerifiedClaim {
  const rawRefs = claim.refs && claim.refs.length > 0 ? claim.refs : extractRefs(claim.text);
  const sources: CitedSource[] = [];
  const invalidRefs: string[] = [];

  for (const raw of rawRefs) {
    const source = resolveRef(pack, raw);
    if (source) {
      if (!sources.some((s) => s.ref === source.ref)) sources.push(source);
    } else {
      const label = normalizeRef(raw) ?? String(raw);
      if (!invalidRefs.includes(label)) invalidRefs.push(label);
    }
  }

  const quotes = (claim.quotes ?? []).map((q) => verifyQuote(pack, q.ref, q.quote));

  let status: ClaimEvidenceStatus;
  if (sources.length > 0) {
    status = quotes.every((q) => q.status === "verified") ? "supported" : "needs-check";
  } else {
    status = invalidRefs.length > 0 ? "unverifiable" : "no-evidence";
  }

  return {
    text: claim.text,
    sources,
    invalidRefs,
    quotes,
    status,
    interpretationVerified: false,
  };
}

export function verifyClaims(pack: EvidencePack, claims: AiClaim[]): VerifiedClaim[] {
  return claims.map((claim) => verifyClaim(pack, claim));
}

/** 검증된 주장들에서 실제로 근거가 된 자료를 번호 순으로 모은다(결과 하단의 근거 목록용). */
export function collectCitedSources(claims: VerifiedClaim[]): CitedSource[] {
  const map = new Map<string, CitedSource>();
  for (const claim of claims) {
    for (const source of claim.sources) map.set(source.ref, source);
  }
  return [...map.values()].sort((a, b) => Number(a.ref.slice(1)) - Number(b.ref.slice(1)));
}
