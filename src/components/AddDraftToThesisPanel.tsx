"use client";

import Link from "next/link";
import { useState } from "react";
import { useActionState } from "react";
import {
  addDraftSectionToThesisAction,
  type AddDraftSectionActionState,
} from "@/lib/thesis/actions";
import type { ThesisSectionType } from "@/lib/types";

const initialState: AddDraftSectionActionState = { status: "idle", message: "" };

export default function AddDraftToThesisPanel({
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
    addDraftSectionToThesisAction,
    initialState
  );
  const [expanded, setExpanded] = useState(false);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [sectionType, setSectionType] = useState<ThesisSectionType>("chapter");
  const [heading, setHeading] = useState(
    [topic, writingTypeLabel].filter(Boolean).join(" ")
  );

  const added = state.status === "success";

  if (projects.length === 0) {
    return (
      <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
        논문에 추가하려면 먼저 연구 프로젝트를 생성하세요.
      </p>
    );
  }

  // 한 번 성공적으로 추가되면, 같은 초안에 대해 다시 추가 버튼을 보여주지
  // 않는다 — 중복 클릭으로 같은 섹션이 여러 번 추가되는 것을 막는다.
  if (added) {
    return (
      <div className="mt-3 flex flex-col gap-1 border-t border-slate-100 pt-3">
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {state.message}
        </p>
        <Link
          href={`/projects/${projectId}/thesis`}
          className="text-xs font-medium text-indigo-600 hover:underline"
        >
          논문 작성 화면에서 확인하기 →
        </Link>
      </div>
    );
  }

  if (!expanded) {
    return (
      <div className="mt-3 border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
        >
          논문에 추가
        </button>
      </div>
    );
  }

  return (
    <form
      action={formAction}
      className="mt-3 flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
    >
      <input type="hidden" name="body" value={draft} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-slate-600">
            추가할 프로젝트
          </label>
          <select
            name="projectId"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          >
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-slate-600">구분</label>
          <select
            name="sectionType"
            value={sectionType}
            onChange={(e) => setSectionType(e.target.value as ThesisSectionType)}
            className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          >
            <option value="chapter">장</option>
            <option value="section">절</option>
          </select>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-slate-600">섹션 제목</label>
        <input
          type="text"
          name="heading"
          value={heading}
          onChange={(e) => setHeading(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-slate-600">
          본문 미리보기 (추가될 내용)
        </label>
        <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs leading-relaxed text-slate-600">
          {draft}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "추가하는 중..." : "이 내용으로 논문에 추가"}
        </button>
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="text-xs text-slate-500 hover:underline"
        >
          취소
        </button>
      </div>

      {state.status === "error" && (
        <p className="text-xs text-rose-700">{state.message}</p>
      )}
    </form>
  );
}
