"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  exportProjectToObsidianAction,
  type ExportActionState,
} from "@/lib/obsidian/actions";

const initialState: ExportActionState = { status: "idle", message: "" };

const STATUS_DOT: Record<string, string> = {
  created: "bg-emerald-500",
  skipped: "bg-amber-500",
  error: "bg-rose-500",
};

export default function ObsidianExportPanel({
  projectId,
  vaultPath,
  previewFolderPath,
}: {
  projectId: string;
  vaultPath: string;
  previewFolderPath: string;
}) {
  const boundAction = exportProjectToObsidianAction.bind(null, projectId);
  const [state, formAction, isPending] = useActionState(
    boundAction,
    initialState
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-900">옵시디언으로 내보내기</h3>
          <p className="mt-1 text-sm text-slate-600">
            현재 저장 경로:{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
              {vaultPath}
            </code>
          </p>
          <p className="mt-1 text-xs text-slate-400">
            저장 위치: {previewFolderPath}
          </p>
        </div>
        <Link
          href="/settings/obsidian"
          className="shrink-0 text-xs font-medium text-indigo-600 hover:underline"
        >
          경로 설정 변경
        </Link>
      </div>

      <form action={formAction} className="mt-4">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "내보내는 중..." : "옵시디언으로 내보내기"}
        </button>
      </form>

      {state.status !== "idle" && (
        <div className="mt-4 flex flex-col gap-2">
          <p
            className={`text-sm font-medium ${
              state.status === "success"
                ? "text-emerald-700"
                : state.status === "partial"
                  ? "text-amber-700"
                  : "text-rose-700"
            }`}
          >
            {state.message}
          </p>
          {state.result?.files.map((f) => (
            <div
              key={f.fileName}
              className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600"
            >
              <span
                className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${
                  STATUS_DOT[f.status] ?? "bg-slate-400"
                }`}
              />
              <span>
                <strong>{f.fileName}</strong> — {f.message}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
