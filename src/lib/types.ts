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
}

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
}

export interface ThesisDocument {
  projectId: string;
  title: string;
  author: string;
  department: string;
  advisor: string;
  submittedAt: string; // 사용자가 입력하는 제출일 (자유 형식 문자열)
  sections: ThesisSection[];
  updatedAt: string; // ISO 8601, 저장될 때마다 갱신
}

export type ThesisDocumentInput = Omit<ThesisDocument, "updatedAt">;
