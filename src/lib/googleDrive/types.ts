// Google Drive 연동 기능을 위한 타입 정의.
// 옵시디언 연동(src/lib/obsidian)과 동일하게, 기존 DataStore와는 별개의
// "내보내기" 계층으로만 동작한다.

export type GoogleDriveFileStatus = "created" | "skipped" | "error";

export interface GoogleDriveFileResult {
  fileName: string;
  status: GoogleDriveFileStatus;
  message: string;
}

export interface GoogleDriveExportResult {
  success: boolean;
  files: GoogleDriveFileResult[];
  message: string;
}

// 지금은 markdown만 실제로 지원하고, google-doc은 추후 구현을 위한 인터페이스만 둔다.
export type GoogleExportFormat = "markdown" | "google-doc";

export interface GoogleAuthStatus {
  connected: boolean;
  email?: string;
  message?: string;
}

// AI 글쓰기에서 생성한 초안을 "AI 초안" 폴더에 저장한 결과.
// AI 생성 자체가 성공했는지와는 무관하게, 저장 동작 자체의 성공/실패만 나타낸다.
export interface SaveAiDraftResult {
  success: boolean;
  fileName?: string;
  message: string;
}
