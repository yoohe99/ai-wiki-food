"use client";

import { useActionState, useState } from "react";
import {
  saveThesisAction,
  type SaveThesisActionState,
} from "@/lib/thesis/actions";
import type {
  ThesisDocument,
  ThesisSection,
  ThesisSectionType,
} from "@/lib/types";

const initialState: SaveThesisActionState = { status: "idle", message: "" };

function createEmptySection(type: ThesisSectionType): ThesisSection {
  return {
    id: `tmp-${Math.random().toString(36).slice(2)}`,
    type,
    heading: "",
    body: "",
  };
}

export default function ThesisForm({
  projectId,
  initialThesis,
  defaultTitle,
  materialsCount,
}: {
  projectId: string;
  initialThesis: ThesisDocument | null;
  defaultTitle: string;
  materialsCount: number;
}) {
  const boundAction = saveThesisAction.bind(null, projectId);
  const [state, formAction, isPending] = useActionState(
    boundAction,
    initialState
  );

  const [sections, setSections] = useState<ThesisSection[]>(
    initialThesis?.sections.length
      ? initialThesis.sections
      : [createEmptySection("chapter")]
  );

  const hasSavedThesis = state.status === "success" || !!initialThesis;

  function updateSection(id: string, patch: Partial<ThesisSection>) {
    setSections((prev) =>
      prev.map((section) =>
        section.id === id ? { ...section, ...patch } : section
      )
    );
  }

  function addSection(type: ThesisSectionType) {
    setSections((prev) => [...prev, createEmptySection(type)]);
  }

  function removeSection(id: string) {
    setSections((prev) =>
      prev.length > 1 ? prev.filter((section) => section.id !== id) : prev
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <input type="hidden" name="sectionsJson" value={JSON.stringify(sections)} />

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="font-semibold text-slate-900">논문 기본 정보</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <label htmlFor="title" className="text-sm font-medium text-slate-700">
              논문 제목
            </label>
            <input
              id="title"
              name="title"
              type="text"
              defaultValue={initialThesis?.title ?? defaultTitle}
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="author" className="text-sm font-medium text-slate-700">
              저자
            </label>
            <input
              id="author"
              name="author"
              type="text"
              defaultValue={initialThesis?.author ?? ""}
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="department" className="text-sm font-medium text-slate-700">
              학과
            </label>
            <input
              id="department"
              name="department"
              type="text"
              defaultValue={initialThesis?.department ?? ""}
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="advisor" className="text-sm font-medium text-slate-700">
              지도교수
            </label>
            <input
              id="advisor"
              name="advisor"
              type="text"
              defaultValue={initialThesis?.advisor ?? ""}
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="submittedAt" className="text-sm font-medium text-slate-700">
              제출일
            </label>
            <input
              id="submittedAt"
              name="submittedAt"
              type="date"
              defaultValue={initialThesis?.submittedAt ?? ""}
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">장·절 구성</h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => addSection("chapter")}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              + 장 추가
            </button>
            <button
              type="button"
              onClick={() => addSection("section")}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              + 절 추가
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          {sections.map((section, index) => (
            <div
              key={section.id}
              className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500">
                    #{index + 1}
                  </span>
                  <select
                    value={section.type}
                    onChange={(e) =>
                      updateSection(section.id, {
                        type: e.target.value as ThesisSectionType,
                      })
                    }
                    className="rounded-md border border-slate-300 px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="chapter">장</option>
                    <option value="section">절</option>
                  </select>
                </div>
                {sections.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeSection(section.id)}
                    className="text-xs font-medium text-rose-600 hover:underline"
                  >
                    삭제
                  </button>
                )}
              </div>
              <input
                type="text"
                value={section.heading}
                onChange={(e) =>
                  updateSection(section.id, { heading: e.target.value })
                }
                placeholder={
                  section.type === "chapter" ? "예) 1장 서론" : "예) 1.1 연구 배경"
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
              <textarea
                value={section.body}
                onChange={(e) =>
                  updateSection(section.id, { body: e.target.value })
                }
                rows={4}
                placeholder="본문 내용을 입력하세요."
                className="resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
          ))}
        </div>
      </section>

      <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-500">
        {materialsCount > 0
          ? `등록된 연구 자료 ${materialsCount}건이 참고문헌에 자동으로 포함됩니다.`
          : "현재 등록된 연구 자료가 없어 참고문헌 없이 생성됩니다. 자료를 등록하면 자동으로 포함됩니다."}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "저장 중..." : "논문 정보 저장"}
        </button>

        {hasSavedThesis ? (
          <a
            href={`/api/projects/${projectId}/thesis/hwpx`}
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            HWPX 다운로드
          </a>
        ) : (
          <span className="text-xs text-slate-400">
            저장 후 다운로드할 수 있습니다.
          </span>
        )}
      </div>

      {state.status !== "idle" && (
        <p
          className={`text-sm ${
            state.status === "success" ? "text-emerald-700" : "text-rose-700"
          }`}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
