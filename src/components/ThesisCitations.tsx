"use client";

import { useState } from "react";
import MaterialPicker, { type PickerMaterial } from "@/components/MaterialPicker";
import { fieldLabel, REFERENCE_KIND_LABEL } from "@/lib/bibliography/references";
import { CITATION_STYLE_IDS, CITATION_STYLES, type CitationStyleId } from "@/lib/bibliography/styles";
import { biblioSummary, doiUrl } from "@/lib/materials";
import {
  thesisCitationText,
  type ThesisCitationReport,
  type ThesisMaterial,
  type ThesisSectionCitations,
} from "@/lib/thesis/citations";
import type { ThesisCitationRef, ThesisSection } from "@/lib/types";

// 논문 화면의 인용 연결(STEP 10-8).
// - SectionCitationEditor: 절마다 인용 자료를 고르고(10-5의 자료 선택 화면 재사용), 본문에 [M3] 표기를 넣는다.
// - ThesisCitationSummary: 논문 전체에서 인용된 자료와 참고문헌(10-6 인용 스타일 재사용)을 보여 준다.

export type ThesisPickerMaterial = PickerMaterial & ThesisMaterial;

export const THESIS_MAX_CITED_PER_SECTION = 30;

function materialLine(m: ThesisMaterial): string {
  return [m.authors || "저자 미입력", m.year || "연도 미입력"].join(" · ");
}

export function SectionCitationEditor({
  section,
  index,
  materials,
  materialMap,
  projects,
  projectId,
  registry,
  report,
  onChangeSelection,
  onInsertRef,
}: {
  section: ThesisSection;
  index: number;
  materials: ThesisPickerMaterial[];
  materialMap: ReadonlyMap<string, ThesisPickerMaterial>;
  projects: { id: string; name: string }[];
  projectId: string;
  registry: ThesisCitationRef[];
  report: ThesisSectionCitations | undefined;
  onChangeSelection: (ids: string[]) => void;
  onInsertRef: (ref: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = section.citedMaterialIds ?? [];
  const refOf = (id: string) => registry.find((r) => r.materialId === id)?.ref ?? "M?";
  const cited = new Set(report?.citedRefs ?? []);
  const warnings = [
    ...(report?.unlinkedRefs.length
      ? [`본문의 ${report.unlinkedRefs.map((r) => `[${r}]`).join(", ")}은(는) 연결된 자료가 없어 인용으로 세지 않습니다.`]
      : []),
    ...(report?.missingMaterialRefs.length
      ? [`${report.missingMaterialRefs.join(", ")}에 연결된 자료가 Library에 없습니다(삭제된 자료).`]
      : []),
    ...(report?.notInSelectionRefs.length
      ? [`${report.notInSelectionRefs.join(", ")}은(는) 다른 절에서 고른 자료입니다. 인용으로는 셉니다.`]
      : []),
  ];

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700">
          이 절의 인용 자료 {selected.length}건
          {selected.length > 0 && (
            <span className="ml-1 font-normal text-slate-500">
              (본문 표기 {selected.filter((id) => cited.has(refOf(id))).length}건)
            </span>
          )}
        </p>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          {open ? "자료 선택 닫기" : "Library에서 자료 선택"}
        </button>
      </div>

      {open && (
        <MaterialPicker
          materials={materials}
          projects={projects}
          selectedIds={selected}
          onChange={onChangeSelection}
          maxSelected={THESIS_MAX_CITED_PER_SECTION}
          initialProjectId={projectId}
          legend="인용할 자료 선택"
          description="고른 자료는 논문 전체에서 같은 번호(M1, M2 …)를 받습니다. 본문에 그 번호를 표기해야 인용으로 셉니다."
          refLabel={(id) => refOf(id)}
          idPrefix={`cite-${index}`}
        />
      )}

      {selected.length === 0 ? (
        <p className="text-xs text-slate-500">
          인용 자료가 없습니다. 자료를 고르면 본문에 [M1] 같은 표기를 넣어 인용할 수 있습니다.
        </p>
      ) : (
        <ul aria-label={`${index + 1}번째 절의 인용 자료`} className="flex flex-col gap-1.5">
          {selected.map((id) => {
            const m = materialMap.get(id);
            const ref = refOf(id);
            const isCited = cited.has(ref);
            return (
              <li key={id} className="flex flex-col gap-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs sm:flex-row sm:items-start">
                <span className="w-fit shrink-0 rounded bg-navy-100 px-1.5 py-0.5 font-semibold text-navy-800">{ref}</span>
                <div className="min-w-0 flex-1">
                  {m ? (
                    <>
                      <p className="break-words text-sm text-slate-800">{m.title || "(제목 없음)"}</p>
                      <p className="break-words text-slate-500">
                        {materialLine(m)}
                        {biblioSummary(m) && ` · ${biblioSummary(m)}`}
                      </p>
                      {m.doi && (
                        <a href={doiUrl(m.doi)} target="_blank" rel="noreferrer" className="break-all text-navy-700 hover:underline">
                          DOI {m.doi}
                        </a>
                      )}
                    </>
                  ) : (
                    <p className="text-rose-700">Library에서 찾을 수 없는 자료입니다(삭제되었을 수 있음).</p>
                  )}
                  <p className={isCited ? "text-emerald-700" : "text-amber-700"}>
                    {isCited ? "본문에 표기됨" : "아직 본문에 표기가 없어 참고문헌에 들어가지 않습니다"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onInsertRef(ref)}
                  className="w-fit shrink-0 rounded-md border border-navy-200 bg-white px-2 py-1 font-semibold text-navy-800 hover:bg-navy-50"
                >
                  본문에 [{ref}] 넣기
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {warnings.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-amber-800">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ThesisCitationSummary({
  sections,
  report,
  styleId,
  onStyleChange,
  materialMap,
}: {
  sections: ThesisSection[];
  report: ThesisCitationReport;
  styleId: CitationStyleId;
  onStyleChange: (id: CitationStyleId) => void;
  materialMap: ReadonlyMap<string, ThesisPickerMaterial>;
}) {
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const incomplete = report.references.filter((r) => r.missing.length > 0);
  const sectionName = (i: number) => sections[i]?.heading.trim() || `#${i + 1}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(thesisCitationText({ sections }, report));
      setCopyMessage("본문(인용 변환)과 참고문헌을 복사했습니다.");
    } catch {
      setCopyMessage("복사하지 못했습니다. 미리보기에서 직접 선택해 복사하세요.");
    }
  }

  return (
    <section aria-label="인용 및 참고문헌" className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">인용 및 참고문헌</h2>
        <div role="radiogroup" aria-label="인용 스타일" className="flex gap-1.5 text-xs">
          {CITATION_STYLE_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={styleId === id}
              onClick={() => onStyleChange(id)}
              className={`rounded-full border px-2.5 py-1 font-medium ${
                styleId === id ? "border-navy-700 bg-navy-700 text-white" : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {CITATION_STYLES[id].label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-slate-500">
        본문에 [M1] 같은 표기가 있고 그 번호가 자료와 연결된 경우만 인용으로 셉니다. 번호 방식은 논문 처음부터 처음 인용된
        순서로 번호를 매깁니다. 저장된 본문은 [M1] 표기 그대로 두고, 아래는 미리보기입니다. 일반적인 형식이며 특정 학술지의 투고
        규정과 같다고 보장하지 않습니다.
      </p>

      {!report.hasCitationData && report.references.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
          아직 인용 정보가 없습니다. 각 절의 &lsquo;Library에서 자료 선택&rsquo;으로 인용할 자료를 고르고 본문에 번호를 넣어 보세요.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-slate-800">참고문헌 ({report.references.length})</h3>
            {report.references.length === 0 ? (
              <p className="text-xs text-slate-500">본문에서 인용된 자료가 없어 참고문헌이 비어 있습니다.</p>
            ) : (
              <ol aria-label="논문 참고문헌" className="flex flex-col gap-2">
                {report.references.map((r) => (
                  <li key={r.materialId} className="rounded-lg border border-slate-200 p-3 text-xs">
                    <p className="break-words text-sm leading-6 text-slate-800">
                      {r.label && <span className="mr-1 font-semibold">{r.label}</span>}
                      {r.text}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-slate-500">
                      <span className="rounded bg-navy-100 px-1 font-semibold text-navy-800">{r.ref}</span>
                      <span>{REFERENCE_KIND_LABEL[r.kind]}</span>
                      <span>
                        · {r.sectionIndexes.map(sectionName).join(", ")}에서 {r.citationCount}회 인용
                      </span>
                    </p>
                    {r.missing.length > 0 && (
                      <p className="mt-1 text-amber-800">
                        서지정보 불완전 — 비어 있는 항목: {r.missing.map((f) => fieldLabel(f, r.kind)).join(", ")}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {incomplete.length > 0 && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                서지정보가 불완전한 자료 {incomplete.length}건은 빈 항목을 채우지 않고 &lsquo;[… 확인 필요]&rsquo;로 표시했습니다.
              </p>
            )}
            {report.selectedButUncited.length > 0 && (
              <div className="text-xs text-slate-600">
                <p className="font-semibold">골랐지만 본문에 표기가 없어 참고문헌에서 뺀 자료</p>
                <ul aria-label="인용되지 않은 자료" className="list-disc pl-5">
                  {report.selectedButUncited.map((id) => (
                    <li key={id} className="break-words">
                      {materialMap.get(id)?.title ?? "(Library에 없는 자료)"}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <details className="rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-semibold text-slate-800">본문 인용 미리보기</summary>
            <div aria-label="본문 인용 미리보기" className="mt-3 flex flex-col gap-3 text-sm leading-7 text-slate-800">
              {sections.map((s, i) => (
                <div key={s.id}>
                  <p className="font-semibold">{s.heading.trim() || "(제목 없음)"}</p>
                  <p className="whitespace-pre-wrap break-words">{report.sections[i]?.convertedBody || "(본문 없음)"}</p>
                </div>
              ))}
            </div>
          </details>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              본문과 참고문헌 복사
            </button>
            {copyMessage && <span className="text-xs text-slate-500">{copyMessage}</span>}
          </div>
        </>
      )}
    </section>
  );
}
