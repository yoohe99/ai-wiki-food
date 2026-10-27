"use client";

import { useState, type FormEvent } from "react";
import type { WritingType } from "@/lib/ai/types";
import SaveAiDraftToDrivePanel from "@/components/SaveAiDraftToDrivePanel";
import AddDraftToThesisPanel from "@/components/AddDraftToThesisPanel";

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
}: {
  projects: { id: string; name: string }[];
}) {
  const [status, setStatus] = useState<Status>("idle");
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

    const formData = new FormData(event.currentTarget);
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

  return (
    <div className="flex flex-col gap-5">
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="topic" className="text-sm font-medium text-slate-700">
            연구 주제 <span className="text-rose-500">*</span>
          </label>
          <input
            id="topic"
            name="topic"
            type="text"
            required
            placeholder="예) 한중 김치·파오차이 발효문화 비교"
            className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="writingType" className="text-sm font-medium text-slate-700">
            작성할 글의 종류 <span className="text-rose-500">*</span>
          </label>
          <select
            id="writingType"
            name="writingType"
            defaultValue="introduction"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          >
            {WRITING_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="keyPoints" className="text-sm font-medium text-slate-700">
            핵심 내용 <span className="text-rose-500">*</span>
          </label>
          <textarea
            id="keyPoints"
            name="keyPoints"
            required
            rows={6}
            placeholder="글에 반드시 포함되어야 할 핵심 주장, 데이터, 인용 등을 정리해 입력하세요."
            className="resize-none rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={status === "loading"}
            className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {status === "loading" ? (
              <span className="flex items-center gap-2">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                AI가 초안을 작성하는 중...
              </span>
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

      {draft && (
        <div className="rounded-xl border border-emerald-200 bg-white p-6 shadow-sm">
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
