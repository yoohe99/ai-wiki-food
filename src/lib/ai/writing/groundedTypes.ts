import type {
  CitedSource,
  ClaimEvidenceStatus,
  QuoteCheck,
} from "@/lib/ai/analysis/citations";
import type { ExcludedMaterial } from "@/lib/ai/analysis/evidence";
import type { MaterialType } from "@/lib/types";

// 자료 기반 AI 글쓰기(STEP 10-5)의 화면·서버 공용 타입과 이름표.
// 브라우저에서도 읽으므로 저장소·Gemini 호출 코드는 여기에 넣지 않는다.
// 기존 글쓰기(/api/ai/draft, src/lib/ai/types.ts)와는 별도의 흐름이다.

export const GROUNDED_RESULT_FORMAT = "grounded-draft/v1";

/** 자료 기반 글의 유형. 기존 글쓰기의 WritingType과는 별개다. */
export const GROUNDED_WRITING_TYPES = {
  background: "연구 배경",
  "literature-review": "선행연구 검토",
  comparison: "비교 분석",
  paragraph: "일반 학술문단",
} as const;

export type GroundedWritingType = keyof typeof GROUNDED_WRITING_TYPES;

/** 원하는 분량. 문단 수·글자 수 안내와 출력 한도가 함께 정해진다. */
export const GROUNDED_LENGTHS = {
  short: "짧게 (1문단, 400자 내외)",
  medium: "보통 (2~3문단, 1,000자 내외)",
  long: "길게 (4~5문단, 2,000자 내외)",
} as const;

export type GroundedLength = keyof typeof GROUNDED_LENGTHS;

/** 화면과 서버가 함께 쓰는 입력 제한. */
export const GROUNDED_MAX_MATERIALS = 10;
export const GROUNDED_TOPIC_MAX = 200;
export const GROUNDED_DIRECTION_MAX = 2000;

/**
 * 문장이 무엇에 기대고 있는지(AI가 밝힌 것).
 * quote: 직접 인용 / paraphrase: 요약·재서술 / memo: 사용자 메모 기반 / none: 근거 없음
 */
export type GroundedBasis = "quote" | "paraphrase" | "memo" | "none";

export const GROUNDED_BASIS_LABEL: Record<GroundedBasis, string> = {
  quote: "직접 인용",
  paraphrase: "요약·재서술",
  memo: "사용자 메모 기반",
  none: "근거 없음",
};

/**
 * 앱이 판정한 문장 상태.
 * - supported: 선택한 자료의 번호가 있고 인용문도 원문에서 확인됨(해석의 정확성은 별개)
 * - needs-check: 번호는 있으나 인용문·페이지·연도 등 일부를 원문에서 확인하지 못함
 * - unverifiable: 선택하지 않은 번호만 있음 → 유효한 출처가 아님
 * - no-evidence: 근거 번호가 없음 → 근거 확인 필요
 * - memo: 사용자 메모에만 기대고 있음 → 자료의 사실이 아님
 */
export type GroundedSentenceStatus = ClaimEvidenceStatus | "memo";

export const GROUNDED_STATUS_LABEL: Record<GroundedSentenceStatus, string> = {
  supported: "출처 확인",
  "needs-check": "확인 필요",
  unverifiable: "출처 확인 불가",
  "no-evidence": "근거 확인 필요",
  memo: "사용자 메모 기반",
};

/** 앱이 문장에서 찾아낸 추가 경고. */
export type GroundedFlag =
  | "page-not-in-source" // 원문에 없는 페이지 번호
  | "year-not-in-source" // 근거 자료에서 확인되지 않는 연도
  | "doi-not-in-source" // 근거 자료의 DOI와 다른 DOI
  | "quote-unverified" // 직접 인용이라고 했지만 원문에서 찾지 못함
  | "marked-unsupported" // AI가 스스로 '근거 확인 필요'라고 표시
  | "conflict-one-source"; // 자료 간 차이라고 했지만 유효한 근거 자료가 1건 이하

export const GROUNDED_FLAG_LABEL: Record<GroundedFlag, string> = {
  "page-not-in-source": "원문에서 확인되지 않는 페이지 표기",
  "year-not-in-source": "근거 자료에서 확인되지 않는 연도",
  "doi-not-in-source": "근거 자료와 다른 DOI",
  "quote-unverified": "직접 인용문을 원문에서 찾지 못함",
  "marked-unsupported": "AI가 근거 확인 필요로 표시",
  "conflict-one-source": "자료 간 차이인데 유효한 근거 자료가 2건 미만",
};

/** 본문에 남기는 '근거 확인 필요' 표시 문구(AI와 앱이 함께 쓴다). */
export const NEEDS_EVIDENCE_MARK = "근거 확인 필요";

export interface GroundedSentence {
  text: string; // AI가 쓴 문장 그대로([M1] 표기 포함)
  display: string; // 화면용: [M1] 같은 근거 표기를 뗀 문장
  basis: GroundedBasis;
  sources: CitedSource[]; // 선택한 자료에 실제로 있는 번호만
  invalidRefs: string[]; // 선택한 자료에 없는 번호(유효한 출처가 아님)
  quotes: QuoteCheck[];
  flags: GroundedFlag[];
  status: GroundedSentenceStatus;
}

export interface GroundedParagraph {
  sentences: GroundedSentence[];
}

/** 결과 화면의 자료 목록. 서지정보는 AI가 아니라 저장된 자료에서 가져온다. */
export interface GroundedSource {
  ref: string; // "M1"
  materialId: string;
  projectId: string;
  title: string;
  authors: string;
  year: string;
  typeLabel: string;
  materialType: MaterialType | null; // 참고문헌 형식 구분용(STEP 10-6)
  journalName: string;
  volume: string;
  issue: string;
  pages: string;
  doi: string;
  publisher: string;
  publicationPlace: string;
  source: string;
  url: string;
  // 출처를 다시 확인할 수 있도록 AI에 실제로 넘긴 내용을 함께 보낸다(잘렸으면 잘린 내용).
  abstract: string;
  excerpt: string;
  memo: string;
  truncated: boolean;
  usedCount: number; // 본문·차이점에서 이 자료를 근거로 든 문장 수
}

export interface GroundedStats {
  sentences: number;
  supported: number;
  needsCheck: number;
  unverifiable: number;
  noEvidence: number;
  memo: number;
}

export interface GroundedDraftResult {
  format: typeof GROUNDED_RESULT_FORMAT;
  topic: string;
  writingType: GroundedWritingType;
  length: GroundedLength;
  paragraphs: GroundedParagraph[];
  conflicts: GroundedSentence[]; // 자료 간 서로 다른 주장
  insufficientEvidence: string[];
  sources: GroundedSource[];
  excluded: ExcludedMaterial[];
  stats: GroundedStats;
}

/** /api/ai/draft-grounded 응답. 기존 /api/ai/draft 응답(connected·success·message)과 같은 틀이다. */
export interface GroundedDraftResponse {
  connected: boolean;
  success: boolean;
  message: string;
  result?: GroundedDraftResult;
}
