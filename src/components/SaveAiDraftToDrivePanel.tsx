"use client";

import { useActionState } from "react";
import {
  saveAiDraftToGoogleDriveAction,
  type SaveDraftActionState,
} from "@/lib/googleDrive/actions";

const initialState: SaveDraftActionState = { status: "idle", message: "" };

export default function SaveAiDraftToDrivePanel({
  projects,
  topic,
  writingTypeLabel,
  draft,
}: {
  projects: { id: string; name: string }[];
  topic: string;
  writingTypeLabel: string;
  draft: string;
}) {
  const [state, formAction, isPending] = useActionState(
    saveAiDraftToGoogleDriveAction,
    initialState
  );

  if (projects.length === 0) {
    return (
      <p className="mt-4 border-t border-slate-100 pt-4 text-xs text-slate-500">
        저장할 연구 프로젝트가 없습니다. 먼저 프로젝트를 생성하세요.
      </p>
    );
  }

  return (
    <form
      action={formAction}
      className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4"
    >
      <input type="hidden" name="topic" value={topic} />
      <input type="hidden" name="writingTypeLabel" value={writingTypeLabel} />
      <input type="hidden" name="draft" value={draft} />

      <div className="flex flex-wrap items-center gap-2">
        <label
          htmlFor="save-draft-project"
          className="text-xs font-medium text-slate-600"
        >
          저장할 프로젝트
        </label>
        <select
          id="save-draft-project"
          name="projectId"
          defaultValue={projects[0]?.id}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
        >
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>

        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "저장 중..." : "Google Drive에 저장"}
        </button>
      </div>

      {state.status !== "idle" && (
        <p
          className={`text-xs ${
            state.status === "success" ? "text-emerald-700" : "text-rose-700"
          }`}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
