"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  exportProjectToGoogleDriveAction,
  type GoogleExportActionState,
} from "@/lib/googleDrive/actions";
import type { GoogleAuthStatus } from "@/lib/googleDrive/types";

const initialState: GoogleExportActionState = { status: "idle", message: "" };

const STATUS_DOT: Record<string, string> = {
  created: "bg-emerald-500",
  skipped: "bg-amber-500",
  error: "bg-rose-500",
};

export default function GoogleDriveExportPanel({
  projectId,
  authStatus,
}: {
  projectId: string;
  authStatus: GoogleAuthStatus;
}) {
  const boundAction = exportProjectToGoogleDriveAction.bind(null, projectId);
  const [state, formAction, isPending] = useActionState(
    boundAction,
    initialState
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-900">
            Google Drive로 내보내기
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            연결 상태:{" "}
            {authStatus.connected ? (
              <span className="text-emerald-700">
                연결됨{authStatus.email ? ` (${authStatus.email})` : ""}
              </span>
            ) : (
              <span className="text-slate-500">연결 안 됨</span>
            )}
          </p>
        </div>
        <Link
          href="/settings/google-drive"
          className="shrink-0 text-xs font-medium text-indigo-600 hover:underline"
        >
          연결 설정
        </Link>
      </div>

      {authStatus.connected ? (
        <form
          action={formAction}
          className="mt-4 flex flex-wrap items-center gap-3"
        >
          <select
            name="format"
            defaultValue="markdown"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          >
            <option value="markdown">Markdown (.md)</option>
            <option value="google-doc">Google Docs (준비 중)</option>
          </select>
          <button
            type="submit"
            disabled={isPending}
            className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPending ? "내보내는 중..." : "Google Drive로 내보내기"}
          </button>
        </form>
      ) : (
        <p className="mt-4 text-sm text-slate-500">
          내보내려면 먼저{" "}
          <Link
            href="/settings/google-drive"
            className="text-indigo-600 hover:underline"
          >
            설정 화면
          </Link>
          에서 Google 계정을 연결하세요.
        </p>
      )}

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
