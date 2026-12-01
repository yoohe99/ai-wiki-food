import type { VerifiedClaim } from "@/lib/ai/analysis/citations";

// 앱 전역에서 사용하는 핵심 데이터 타입 정의

export interface ResearchProject {
  id: string;
  name: string; // 프로젝트명
  topic: string; // 연구 주제
  description: string; // 설명
  createdAt: string; // ISO 8601 생성일
  updatedAt?: string; // ISO 8601 마지막 수정일 (수정한 적 없으면 없음)
}

// 연구 자료 분류 값. 화면 표시용 한국어 라벨은 src/lib/materials.ts에 둔다.
export type MaterialType =
  | "journal-article" // 학술논문
  | "thesis" // 학위논문
  | "news" // 뉴스 기사
  | "book" // 도서
  | "report" // 보고서
  | "web" // 웹페이지
  | "video" // 영상
  | "other"; // 기타

export type MaterialLanguage = "ko" | "zh" | "en" | "other";

export type MaterialStatus =
  | "collected" // 수집
  | "reviewing" // 검토 중
  | "planned" // 활용 예정
  | "cited"; // 인용 완료

export type MaterialRelevance = 1 | 2 | 3 | 4 | 5;

export interface ResearchMaterial {
  id: string;
  projectId: string;
  title: string; // 논문 제목
  authors: string; // 저자
  year: string; // 발행 연도
  keywords: string; // 키워드
  abstract: string; // 초록
  memo: string; // 나의 관점 및 연구 메모
  createdAt: string; // ISO 8601 등록일
  updatedAt?: string; // ISO 8601 마지막 수정일 (수정한 적 없으면 없음)

  // 아래 항목은 자료 구조 확장 때 추가됐다. 기존 db.json의 자료에는 없을 수 있으므로
  // 조회 시 normalizeMaterial()이 기본값을 채워 준다(저장된 원본은 건드리지 않음).
  materialType: MaterialType | null; // 자료 유형, null = 미지정
  language: MaterialLanguage | null; // 언어, null = 미지정
  source: string; // 출처 (학술지명·언론사·출판사 등)
  url: string;
  tags: string; // 태그 (쉼표로 구분, keywords와 같은 방식)
  relevance: MaterialRelevance | null; // 연구 관련도 1~5, null = 미평가
  status: MaterialStatus; // 연구 상태
  excerpt: string; // 본문 발췌
  chapterSection: string; // 논문 활용 장·절

  // 상세 서지정보(STEP 10-4). 본문 인용·각주·참고문헌·HWPX 출력용. 모두 선택 항목이며,
  // 기존 자료에는 없을 수 있어 조회 시 normalizeMaterial()이 빈 문자열로 채운다.
  journalName: string; // 학술지명(뉴스는 매체명)
  volume: string; // 권
  issue: string; // 호
  pages: string; // 페이지 범위
  doi: string; // DOI(접두어 없이, 예: 10.1234/abcd)
  publisher: string; // 출판사(학위논문은 수여 기관, 보고서는 발행 기관)
  publicationPlace: string; // 발행지
}

// 상세 서지정보 항목 이름. 등록·수정·CSV가 같은 목록을 쓴다.
export const BIBLIO_FIELDS = [
  "journalName",
  "volume",
  "issue",
  "pages",
  "doi",
  "publisher",
  "publicationPlace",
] as const;
export type BiblioField = (typeof BIBLIO_FIELDS)[number];

// 프로젝트 삭제 시 함께 정리되는 연결 데이터. 삭제 전에 보관 파일로 남긴다.
export interface DeletedProjectBundle {
  project: ResearchProject;
  materials: ResearchMaterial[];
  thesis?: ThesisDocument;
  provisioningLog: ProvisioningLogEntry[];
}

export type NewResearchProjectInput = Pick<
  ResearchProject,
  "name" | "topic" | "description"
>;

// 기존 입력 항목은 필수, 확장 항목은 선택. 빠진 확장 항목은 기본값으로 저장된다.
export type NewResearchMaterialInput = Pick<
  ResearchMaterial,
  "title" | "authors" | "year" | "keywords" | "abstract" | "memo"
> &
  Partial<
    Pick<
      ResearchMaterial,
      | "materialType"
      | "language"
      | "source"
      | "url"
      | "tags"
      | "relevance"
      | "status"
      | "excerpt"
      | "chapterSection"
      | BiblioField
    >
  >;

// 프로젝트 생성 시 Google Drive/옵시디언 폴더 자동 생성 이력.
// 성공 여부와 관계없이 시도할 때마다 한 건씩 기록해 이력 테이블로 보여준다.
export type ProvisioningProvider = "obsidian" | "google-drive";

// success: 생성/확인 성공, failed: 시도했으나 오류 발생,
// skipped: 설정이 안 되어 있어(Drive 미연결 등) 시도하지 않음
export type ProvisioningStatus = "success" | "failed" | "skipped";

export interface ProvisioningLogEntry {
  id: string;
  projectId: string;
  projectName: string; // 테이블에서 프로젝트명을 바로 보여주기 위해 비정규화해서 저장
  provider: ProvisioningProvider;
  status: ProvisioningStatus;
  location?: string; // 생성(시도)된 폴더의 경로 또는 위치 설명
  message: string;
  attemptedAt: string; // ISO 8601
}

export type NewProvisioningLogEntryInput = Omit<ProvisioningLogEntry, "id">;

// 학위논문 작성 기능. 프로젝트 1개당 논문 1개를 저장한다(projectId가 키 역할).
export type ThesisSectionType = "chapter" | "section"; // 장 | 절

export interface ThesisSection {
  id: string;
  type: ThesisSectionType;
  heading: string;
  body: string;
  // 이 절에서 인용하려고 고른 Library 자료 id(STEP 10-8). 없으면 인용 정보가 없는 예전 절이다.
  citedMaterialIds?: string[];
}

/** 논문 전체에서 쓰는 근거 번호 하나. 본문의 [M3]이 어떤 자료인지 알려 준다. */
export interface ThesisCitationRef {
  ref: string; // "M3"
  materialId: string;
}

export interface ThesisDocument {
  projectId: string;
  title: string;
  author: string;
  department: string;
  advisor: string;
  submittedAt: string; // 사용자가 입력하는 제출일 (자유 형식 문자열)
  sections: ThesisSection[];
  // 논문 전체 기준 근거 번호표(STEP 10-8). 같은 자료는 모든 절에서 같은 번호를 쓴다. 없으면 인용 정보가 없는 예전 논문이다.
  citationRegistry?: ThesisCitationRef[];
  updatedAt: string; // ISO 8601, 저장될 때마다 갱신
}

export type ThesisDocumentInput = Omit<ThesisDocument, "updatedAt">;

// AI 분석 기록. 분석 결과를 앱 안(db.json의 aiAnalyses)에 저장해 다시 열거나 지울 수 있게 한다.
// 이름·라벨·기본값 처리는 src/lib/ai/analysis/schema.ts에 있다.
export type AiAnalysisKind =
  | "summary" // 개별 자료 요약
  | "compare" // 자료 비교(공통점·차이점)
  | "trend" // 연구 동향
  | "gap" // 연구 공백
  | "questions" // 연구 질문·후속 연구 제안
  | "research-question" // 연구 질문 후보·후속 연구 방향 제안(STEP 9-9)
  | "qa"; // 연구 Q&A

export type AiAnalysisStatus =
  | "pending" // 기록만 만들어졌고 결과가 아직 없음
  | "completed" // 결과 저장됨
  | "failed"; // 분석 시도가 실패함(errorMessage에 사유)

/** 분석 당시 근거 번호와 자료의 대응. 나중에 자료가 바뀌거나 지워져도 무엇을 근거로 했는지 남는다. */
export interface AiAnalysisEvidenceRef {
  ref: string; // "M1"
  materialId: string;
  title: string;
  authors: string;
  year: string;
  truncated: boolean; // 길이 제한으로 일부만 AI에 전달됨
}

/** 검증을 거친 주장 한 개. 구조는 citations.ts의 VerifiedClaim과 같다. */
export type AiAnalysisClaim = VerifiedClaim;

export interface AiAnalysisResult {
  summary: string; // 결과 본문(요약·답변 등)
  claims: AiAnalysisClaim[]; // 근거 번호·인용문 검증 결과가 붙은 주장들
  insufficientEvidence: string[]; // AI가 "근거 부족"이라고 밝힌 사항
  // 분석 종류별 추가 구조(비교표, 연도별 동향 등). 종류가 늘어도 이 필드로 확장한다.
  data?: Record<string, unknown>;
}

export interface AiAnalysis {
  id: string;
  schemaVersion: 1; // 결과 구조가 바뀌면 올려서 옛 기록을 구분한다
  kind: AiAnalysisKind;
  title: string;
  request: string; // 사용자 질문 또는 분석 요청 내용
  projectId: string | null; // 프로젝트를 정하지 않고 전체 자료로 분석하면 null
  materialIds: string[]; // 분석 대상으로 고른 자료 id(중복 없음)
  status: AiAnalysisStatus;
  result: AiAnalysisResult | null; // 완료 전에는 null
  evidence: AiAnalysisEvidenceRef[]; // 실제로 AI에 전달된 자료와 번호
  excludedMaterialIds: string[]; // 길이·개수 제한 등으로 전달하지 못한 자료
  errorMessage?: string;
  model?: string; // 사용한 AI 모델 이름(키 등 인증 정보는 저장하지 않음)
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
}

export type NewAiAnalysisInput = Pick<AiAnalysis, "kind" | "request"> &
  Partial<
    Pick<
      AiAnalysis,
      | "title"
      | "projectId"
      | "materialIds"
      | "status"
      | "result"
      | "evidence"
      | "excludedMaterialIds"
      | "errorMessage"
      | "model"
    >
  >;

// 수정 가능한 항목. id·분석 종류·생성일은 바꿀 수 없다.
export type AiAnalysisUpdate = Partial<
  Pick<
    AiAnalysis,
    | "title"
    | "request"
    | "status"
    | "result"
    | "evidence"
    | "excludedMaterialIds"
    | "errorMessage"
    | "model"
  >
>;
