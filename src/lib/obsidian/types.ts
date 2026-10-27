// 옵시디언 연동 기능을 위한 타입 정의.
// 이 모듈은 기존 DataStore(연구 데이터 저장)와는 별개로,
// 저장된 연구 데이터를 옵시디언 Vault에 "내보내는" 역할만 담당한다.

export interface ObsidianSettings {
  vaultPath: string;
}

export type ObsidianFileStatus = "created" | "skipped" | "error";

export interface ObsidianFileResult {
  fileName: string;
  status: ObsidianFileStatus;
  message: string;
}

export interface ObsidianExportResult {
  success: boolean;
  projectFolderPath?: string;
  files: ObsidianFileResult[];
  message: string;
}

export interface ObsidianPathCheckResult {
  ok: boolean;
  message: string;
}
