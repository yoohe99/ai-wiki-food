"use client";

import { useActionState, useMemo, useState } from "react";
import {
  SectionCitationEditor,
  ThesisCitationSummary,
  type ThesisPickerMaterial,
} from "@/components/ThesisCitations";
import { CITATION_STYLES, type CitationStyleId } from "@/lib/bibliography/styles";
import {
  assignRef,
  buildThesisCitations,
  cleanRegistry,
  unlinkedRefsInBodies,
} from "@/lib/thesis/citations";
import {
  saveThesisAction,
  type SaveThesisActionState,
} from "@/lib/thesis/actions";
import type {
  ThesisCitationRef,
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
  libraryMaterials = [],
  projects = [],
}: {
  projectId: string;
  initialThesis: ThesisDocument | null;
  defaultTitle: string;
  materialsCount: number;
  /** 인용할 수 있는 Library 자료(STEP 10-8) */
  libraryMaterials?: ThesisPickerMaterial[];
  projects?: { id: string; name: string }[];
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

  // 논문 전체 인용 번호표와 인용 스타일(STEP 10-8)
  const [registry, setRegistry] = useState<ThesisCitationRef[]>(() =>
    cleanRegistry(initialThesis?.citationRegistry)
  );
  const [citationStyle, setCitationStyle] = useState<CitationStyleId>("author-year");
  const materialMap = useMemo(
    () => new Map(libraryMaterials.map((m) => [m.id, m])),
    [libraryMaterials]
  );
  const citationReport = useMemo(
    () => buildThesisCitations({ sections, citationRegistry: registry }, materialMap, citationStyle),
    [sections, registry, materialMap, citationStyle]
  );

  function changeCitedMaterials(sectionId: string, ids: string[]) {
    let next = registry;
    // 예전 본문에 적힌 연결 안 된 [M1] 같은 번호는 새 자료에 주지 않는다.
    const avoid = unlinkedRefsInBodies(sections, registry);
    for (const id of ids) next = assignRef(next, id, avoid).registry;
    setRegistry(next);
    updateSection(sectionId, { citedMaterialIds: ids });
  }

  // 커서 위치(없으면 본문 끝)에 [M3] 표기를 넣는다.
  function insertRef(section: ThesisSection, ref: string) {
    const el = document.getElementById(`section-body-${section.id}`) as HTMLTextAreaElement | null;
    const mark = `[${ref}]`;
    const at = el && document.activeElement === el ? el.selectionStart : section.body.length;
    const before = section.body.slice(0, at);
    const after = section.body.slice(at);
    const spacer = before && !/\s$/.test(before) ? " " : "";
    updateSection(section.id, { body: `${before}${spacer}${mark}${after}` });
  }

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
      <input type="hidden" name="citationRegistryJson" value={JSON.stringify(registry)} />

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6">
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
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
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
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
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
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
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
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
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
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
            />
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6">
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
                    className="rounded-md border border-slate-300 px-2 py-1 text-xs focus:border-navy-600 focus:outline-none"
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
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
              />
              <textarea
                id={`section-body-${section.id}`}
                value={section.body}
                onChange={(e) =>
                  updateSection(section.id, { body: e.target.value })
                }
                rows={4}
                placeholder="본문 내용을 입력하세요."
                className="resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
              />
              <SectionCitationEditor
                section={section}
                index={index}
                materials={libraryMaterials}
                materialMap={materialMap}
                projects={projects}
                projectId={projectId}
                registry={registry}
                report={citationReport.sections[index]}
                onChangeSelection={(ids) => changeCitedMaterials(section.id, ids)}
                onInsertRef={(ref) => insertRef(section, ref)}
              />
            </div>
          ))}
        </div>
      </section>

      <ThesisCitationSummary
        sections={sections}
        report={citationReport}
        styleId={citationStyle}
        onStyleChange={setCitationStyle}
        materialMap={materialMap}
      />

      <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-500">
        <span className="font-semibold">HWPX 파일 안내: </span>
        본문의 [M1] 표기는 위에서 고른 인용 스타일({CITATION_STYLES[citationStyle].label})로 바뀌고, 참고문헌에는 본문에서
        실제로 인용한 자료만 들어갑니다
        {materialsCount > 0 ? `(이 프로젝트 자료 ${materialsCount}건 중 인용하지 않은 자료는 넣지 않음)` : ""}. 인용한 자료가
        없으면 참고문헌 없이 만들어집니다. HWPX는 <b>마지막으로 저장한 내용</b>으로 만들어지므로, 고친 뒤에는 먼저
        저장하세요.
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "저장 중..." : "논문 정보 저장"}
        </button>

        {hasSavedThesis ? (
          <a
            href={`/api/projects/${projectId}/thesis/hwpx?style=${citationStyle}`}
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            HWPX 다운로드 ({CITATION_STYLES[citationStyle].label})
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
