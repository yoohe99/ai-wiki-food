// 이전 화면과 Server Action이 주고받는 상태(브라우저에서도 import 가능: 비밀 정보 없음)
import type { SourceIssue } from "@/lib/migration/plan";
import type { TableReport, VerifyReport } from "@/lib/migration/service";

export interface MigrationSourceInfo {
  sha256: string;
  bytes: number;
  modifiedAt: string;
}

export type MigrationActionState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | {
      status: "preview";
      source: MigrationSourceInfo;
      reports: TableReport[];
      issues: SourceIssue[];
      canExecute: boolean;
    }
  | {
      status: "executed";
      source: MigrationSourceInfo;
      reports: TableReport[];
      failed?: { label: string; message: string };
      verify?: VerifyReport[];
      allVerified: boolean;
    }
  | { status: "verified"; source: MigrationSourceInfo; verify: VerifyReport[]; allVerified: boolean };

export const MIGRATION_IDLE: MigrationActionState = { status: "idle" };
