"use client";

import { useState, type FormEvent } from "react";
import type { WritingType } from "@/lib/ai/types";
import SaveAiDraftToDrivePanel from "@/components/SaveAiDraftToDrivePanel";
import AddDraftToThesisPanel from "@/components/AddDraftToThesisPanel";
import MaterialPicker, { type PickerMaterial } from "@/components/MaterialPicker";
import GroundedDraftView from "@/components/GroundedDraftView";
import {
  GROUNDED_LENGTHS,
  GROUNDED_MAX_MATERIALS,
  GROUNDED_WRITING_TYPES,
  type GroundedDraftResponse,
  type GroundedDraftResult,
} from "@/lib/ai/writing/groundedTypes";

const WRITING_TYPES: { value: WritingType; label: string }[] = [
  { value: "introduction", label: "서론" },
  { value: "literature-review", label: "선행연구 검토" },
  { value: "methodology", label: "연구 방법" },
  { value: "conclusion", label: "결론" },
  { value: "summary", label: "요약" },
];

type Status = "idle" | "loading" | "done";

interface DraftResponse {
  connected: boolean;
  success: boolean;
  draft?: string;
  message: string;
}

export default function WriteForm({
  projects,
  materials,
  initialProjectId,
}: {
  projects: { id: string; name: string }[];
  materials: PickerMaterial[];
  initialProjectId: string;
}) {
  const [status, setStatus] = useState<Status>("idle");
  // 자료를 1건 이상 선택하면 자료 기반 글쓰기, 아니면 기존 글쓰기로 동작한다.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const grounded = selectedIds.length > 0;
  const [groundedResult, setGroundedResult] = useState<GroundedDraftResult | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [draftMeta, setDraftMeta] = useState<{
    topic: string;
    writingTypeLabel: string;
  } | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("loading");
    setDraft(null);
    setDraftMeta(null);
    setInfoMessage(null);
    setErrorMessage(null);
    setGroundedResult(null);

    const formData = new FormData(event.currentTarget);
    if (grounded) {
      await submitGrounded(formData);
      return;
    }
    const topic = String(formData.get("topic") ?? "");
    const writingType = String(formData.get("writingType") ?? "");
    const payload = {
      topic,
      writingType,
      keyPoints: String(formData.get("keyPoints") ?? ""),
    };

    try {
      const res = await fetch("/api/ai/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as DraftResponse;

      if (data.connected && data.success && data.draft) {
        setDraft(data.draft);
        const writingTypeLabel =
          WRITING_TYPES.find((type) => type.value === writingType)?.label ?? "";
        setDraftMeta({ topic, writingTypeLabel });
      } else if (!data.connected) {
        setInfoMessage(data.message ?? "AI 글쓰기 기능이 아직 연결되지 않았습니다.");
      } else {
        setErrorMessage(data.message ?? "초안 생성에 실패했습니다.");
      }
    } catch {
      setErrorMessage(
        "요청 처리 중 오류가 발생했습니다. 네트워크 상태를 확인한 뒤 다시 시도하세요."
      );
    } finally {
      setStatus("done");
    }
  }

  // 자료 기반 글쓰기: 기존 /api/ai/draft와 분리된 /api/ai/draft-grounded로 보낸다.
  async function submitGrounded(formData: FormData) {
    const payload = {
      topic: String(formData.get("topic") ?? ""),
      direction: String(formData.get("keyPoints") ?? ""),
      writingType: String(formData.get("groundedType") ?? ""),
      length: String(formData.get("length") ?? ""),
      materialIds: selectedIds,
    };
    try {
      const res = await fetch("/api/ai/draft-grounded", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as GroundedDraftResponse;
      if (data.success && data.result) {
        setGroundedResult(data.result);
      } else if (!data.connected) {
        setInfoMessage(data.message ?? "AI 글쓰기 기능이 아직 연결되지 않았습니다.");
      } else {
        setErrorMessage(data.message ?? "초안 생성에 실패했습니다.");
      }
    } catch {
      setErrorMessage(
        "요청 처리 중 오류가 발생했습니다. 네트워크 상태를 확인한 뒤 다시 시도하세요."
      );
    } finally {
      setStatus("done");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-5 rounded-xl border border-slate-200 bg-white p-6"
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="topic" className="text-sm font-medium text-slate-700">
            {grounded ? "글의 주제" : "연구 주제"} <span className="text-rose-500">*</span>
          </label>
          <input
            id="topic"
            name="topic"
            type="text"
            required
            placeholder="예) 한중 김치·파오차이 발효문화 비교"
            className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
          />
        </div>

        <MaterialPicker
          materials={materials}
          projects={projects}
          selectedIds={selectedIds}
          onChange={setSelectedIds}
          maxSelected={GROUNDED_MAX_MATERIALS}
          initialProjectId={initialProjectId}
        />

        {grounded ? (
          <div key="grounded-options" className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="groundedType" className="text-sm font-medium text-slate-700">
                글의 유형 <span className="text-rose-500">*</span>
              </label>
              <select
                id="groundedType"
                name="groundedType"
                defaultValue="background"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
              >
                {Object.entries(GROUNDED_WRITING_TYPES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="length" className="text-sm font-medium text-slate-700">
                원하는 분량 <span className="text-rose-500">*</span>
              </label>
              <select
                id="length"
                name="length"
                defaultValue="medium"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
              >
                {Object.entries(GROUNDED_LENGTHS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <div key="basic-options" className="flex flex-col gap-1.5">
            <label htmlFor="writingType" className="text-sm font-medium text-slate-700">
              작성할 글의 종류 <span className="text-rose-500">*</span>
            </label>
            <select
              id="writingType"
              name="writingType"
              defaultValue="introduction"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
            >
              {WRITING_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="keyPoints" className="text-sm font-medium text-slate-700">
            {grounded ? (
              <>
                핵심 주장 및 작성 방향 <span className="font-normal text-slate-500">(선택 사항)</span>
              </>
            ) : (
              <>
                핵심 내용 <span className="text-rose-500">*</span>
              </>
            )}
          </label>
          <textarea
            id="keyPoints"
            name="keyPoints"
            required={!grounded}
            rows={6}
            placeholder={
              grounded
                ? "강조할 주장이나 글의 방향을 적으세요. 자료로 확인되지 않는 주장은 '근거 확인 필요'로 표시됩니다."
                : "글에 반드시 포함되어야 할 핵심 주장, 데이터, 인용 등을 정리해 입력하세요."
            }
            className="resize-none rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={status === "loading"}
            className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {status === "loading" ? (
              <span className="flex items-center gap-2">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                {grounded ? "선택한 자료로 글을 쓰는 중..." : "AI가 초안을 작성하는 중..."}
              </span>
            ) : grounded ? (
              `선택한 자료 ${selectedIds.length}건으로 초안 생성`
            ) : (
              "AI로 초안 생성 요청"
            )}
          </button>
        </div>

        {infoMessage && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {infoMessage}
          </div>
        )}

        {errorMessage && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {errorMessage}
          </div>
        )}
      </form>

      {groundedResult && <GroundedDraftView result={groundedResult} />}

      {draft && (
        <div className="rounded-xl border border-emerald-200 bg-white p-6">
          <div className="mb-3 flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <h2 className="text-sm font-semibold text-emerald-700">
              AI가 생성한 초안
            </h2>
          </div>
          <p className="mb-3 text-xs text-slate-400">
            AI가 작성한 내용은 참고용 초안입니다. 인용·출처·통계는 반드시
            직접 확인한 뒤 사용하세요.
          </p>
          <div className="whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-sm leading-relaxed text-slate-800">
            {draft}
          </div>

          {draftMeta && (
            <SaveAiDraftToDrivePanel
              key={`drive-${draft}`}
              projects={projects}
              topic={draftMeta.topic}
              writingTypeLabel={draftMeta.writingTypeLabel}
              draft={draft}
            />
          )}

          {draftMeta && (
            <AddDraftToThesisPanel
              key={`thesis-${draft}`}
              projects={projects}
              topic={draftMeta.topic}
              writingTypeLabel={draftMeta.writingTypeLabel}
              draft={draft}
            />
          )}
        </div>
      )}
    </div>
  );
}
