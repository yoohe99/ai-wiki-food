"use client";

import { useActionState } from "react";
import {
  saveObsidianSettingsAction,
  type SettingsActionState,
} from "@/lib/obsidian/actions";

export default function ObsidianSettingsForm({
  currentVaultPath,
}: {
  currentVaultPath: string;
}) {
  const initialState: SettingsActionState = {
    status: "idle",
    message: "",
    vaultPath: currentVaultPath,
  };
  const [state, formAction, isPending] = useActionState(
    saveObsidianSettingsAction,
    initialState
  );

  return (
    <form
      action={formAction}
      className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="vaultPath"
          className="text-sm font-medium text-slate-700"
        >
          옵시디언 보관함(Vault) 경로
        </label>
        <input
          id="vaultPath"
          name="vaultPath"
          type="text"
          defaultValue={state.vaultPath}
          placeholder="예) /Users/사용자명/Documents/Obsidian Vault"
          className="rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
        />
        <p className="text-xs text-slate-500">
          macOS Finder에서 폴더를 Cmd+I(정보 가져오기)로 열면 전체 경로를
          확인할 수 있습니다. 이 경로 아래에 <code>AI-WIKI</code> 폴더가
          생성됩니다.
        </p>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "확인 중..." : "경로 확인 및 저장"}
        </button>
      </div>

      {state.status !== "idle" && (
        <p
          className={`rounded-lg border px-4 py-3 text-sm ${
            state.status === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
