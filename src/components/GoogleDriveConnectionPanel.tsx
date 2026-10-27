"use client";

import { useActionState } from "react";
import {
  disconnectGoogleAction,
  type DisconnectActionState,
} from "@/lib/googleDrive/actions";
import type { GoogleAuthStatus } from "@/lib/googleDrive/types";

const initialState: DisconnectActionState = { status: "idle", message: "" };

export default function GoogleDriveConnectionPanel({
  status,
  envConfigured,
}: {
  status: GoogleAuthStatus;
  envConfigured: boolean;
}) {
  const [state, formAction, isPending] = useActionState(
    disconnectGoogleAction,
    initialState
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <p className="text-sm font-medium text-slate-700">
        연결 상태:{" "}
        {status.connected ? (
          <span className="text-emerald-700">
            연결됨{status.email ? ` (${status.email})` : ""}
          </span>
        ) : (
          <span className="text-slate-500">연결 안 됨</span>
        )}
      </p>
      {status.message && (
        <p className="mt-1 text-xs text-slate-500">{status.message}</p>
      )}

      <div className="mt-4">
        {status.connected ? (
          <form action={formAction}>
            <button
              type="submit"
              disabled={isPending}
              className="rounded-lg border border-rose-300 px-4 py-2.5 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isPending ? "해제 중..." : "연결 해제"}
            </button>
          </form>
        ) : (
          <a
            href={envConfigured ? "/api/auth/google/login" : undefined}
            aria-disabled={!envConfigured}
            className={`inline-block rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors ${
              envConfigured
                ? "bg-indigo-600 hover:bg-indigo-500"
                : "pointer-events-none bg-slate-300"
            }`}
          >
            Google 계정 연결하기
          </a>
        )}
      </div>

      {state.status !== "idle" && (
        <p
          className={`mt-3 text-sm ${
            state.status === "success" ? "text-emerald-700" : "text-rose-700"
          }`}
        >
          {state.message}
        </p>
      )}
    </div>
  );
}
