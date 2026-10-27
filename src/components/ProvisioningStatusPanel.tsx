"use client";

import { useActionState } from "react";
import {
  retryProvisioningAction,
  type RetryProvisioningActionState,
} from "@/lib/provisioning/actions";
import type { ProvisioningLogEntry, ProvisioningProvider } from "@/lib/types";

const initialState: RetryProvisioningActionState = {
  status: "idle",
  message: "",
};

const STATUS_LABEL: Record<string, string> = {
  success: "성공",
  failed: "실패",
  skipped: "건너뜀",
};

const STATUS_COLOR: Record<string, string> = {
  success: "text-emerald-700",
  failed: "text-rose-700",
  skipped: "text-amber-700",
};

function ProviderRow({
  projectId,
  provider,
  label,
  latestEntry,
}: {
  projectId: string;
  provider: ProvisioningProvider;
  label: string;
  latestEntry?: ProvisioningLogEntry;
}) {
  const boundAction = retryProvisioningAction.bind(null, projectId, provider);
  const [state, formAction, isPending] = useActionState(
    boundAction,
    initialState
  );

  const displayStatus = state.status !== "idle" ? state.status : latestEntry?.status;
  const displayMessage =
    state.status !== "idle" ? state.message : latestEntry?.message;
  const displayLocation = state.entry?.location ?? latestEntry?.location;

  return (
    <div className="flex flex-col gap-1 rounded-lg bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-700">{label}</span>
        <span
          className={`text-xs font-semibold ${
            displayStatus ? STATUS_COLOR[displayStatus] : "text-slate-400"
          }`}
        >
          {displayStatus ? STATUS_LABEL[displayStatus] : "시도 기록 없음"}
        </span>
      </div>
      {displayMessage && (
        <p className="text-xs text-slate-500">{displayMessage}</p>
      )}
      {displayLocation && (
        <p className="text-xs text-slate-400">{displayLocation}</p>
      )}
      <form action={formAction} className="mt-1">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending
            ? "시도 중..."
            : latestEntry
              ? "다시 시도"
              : "지금 생성 시도"}
        </button>
      </form>
    </div>
  );
}

export default function ProvisioningStatusPanel({
  projectId,
  obsidianEntry,
  driveEntry,
}: {
  projectId: string;
  obsidianEntry?: ProvisioningLogEntry;
  driveEntry?: ProvisioningLogEntry;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="font-semibold text-slate-900">폴더 자동 생성 상태</h3>
      <p className="mt-1 text-xs text-slate-500">
        프로젝트를 생성할 때 옵시디언/Google Drive에 프로젝트 폴더와 &quot;AI
        초안&quot; 하위 폴더를 자동으로 준비합니다. 실패하거나 건너뛴 경우
        아래에서 다시 시도할 수 있습니다.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <ProviderRow
          projectId={projectId}
          provider="obsidian"
          label="옵시디언"
          latestEntry={obsidianEntry}
        />
        <ProviderRow
          projectId={projectId}
          provider="google-drive"
          label="Google Drive"
          latestEntry={driveEntry}
        />
      </div>
    </div>
  );
}
