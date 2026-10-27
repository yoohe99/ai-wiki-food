// 앱 전역에서 사용하는 핵심 데이터 타입 정의

export interface ResearchProject {
  id: string;
  name: string; // 프로젝트명
  topic: string; // 연구 주제
  description: string; // 설명
  createdAt: string; // ISO 8601 생성일
}

export interface ResearchMaterial {
  id: string;
  projectId: string;
  title: string; // 논문 제목
  authors: string; // 저자
  year: string; // 발행 연도
  keywords: string; // 키워드
  abstract: string; // 초록
  memo: string; // 연구 메모
  createdAt: string; // ISO 8601 등록일
}

export type NewResearchProjectInput = Pick<
  ResearchProject,
  "name" | "topic" | "description"
>;

export type NewResearchMaterialInput = Pick<
  ResearchMaterial,
  "title" | "authors" | "year" | "keywords" | "abstract" | "memo"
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
