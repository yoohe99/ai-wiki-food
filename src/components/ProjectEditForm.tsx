"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  updateProjectAction,
  type SaveProjectActionState,
} from "@/lib/actions";
import type { ResearchProject } from "@/lib/types";

const initialState: SaveProjectActionState = { status: "idle", message: "" };

const INPUT_CLASS =
  "rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100";
const INPUT_ERROR_CLASS =
  "rounded-lg border border-rose-400 px-3 py-2.5 text-sm focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-100";

export default function ProjectEditForm({
  project,
}: {
  project: ResearchProject;
}) {
  const boundAction = updateProjectAction.bind(null, project.id);
  const [state, formAction, isPending] = useActionState(
    boundAction,
    initialState
  );

  // 저장에 실패하면 방금 입력한 값으로 다시 채운다.
  const values = state.values ?? project;
  const errors = state.fieldErrors ?? {};

  return (
    <form
      action={formAction}
      noValidate
      className="flex flex-col gap-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      {state.status === "error" && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {state.message}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="name" className="text-sm font-medium text-slate-700">
          프로젝트명 <span className="text-rose-500">*</span>
        </label>
        <input
          id="name"
          name="name"
          type="text"
          defaultValue={values.name}
          className={errors.name ? INPUT_ERROR_CLASS : INPUT_CLASS}
        />
        {errors.name ? (
          <p className="text-xs text-rose-600">{errors.name}</p>
        ) : (
          <p className="text-xs text-slate-400">
            이름을 바꾸면 이후 옵시디언·Google Drive 내보내기는 새 이름의 폴더로
            저장됩니다. 이전 이름의 폴더와 파일은 그대로 남습니다.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="topic" className="text-sm font-medium text-slate-700">
          연구 주제 <span className="text-rose-500">*</span>
        </label>
        <input
          id="topic"
          name="topic"
          type="text"
          defaultValue={values.topic}
          className={errors.topic ? INPUT_ERROR_CLASS : INPUT_CLASS}
        />
        {errors.topic && <p className="text-xs text-rose-600">{errors.topic}</p>}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="description" className="text-sm font-medium text-slate-700">
          설명 <span className="text-xs font-normal text-slate-400">(선택)</span>
        </label>
        <textarea
          id="description"
          name="description"
          rows={6}
          defaultValue={values.description}
          className={`resize-y ${INPUT_CLASS}`}
        />
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Link
          href={`/projects/${project.id}`}
          className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          취소
        </Link>
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "저장 중..." : "수정 내용 저장"}
        </button>
      </div>
    </form>
  );
}
