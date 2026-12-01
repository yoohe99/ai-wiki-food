"use client";

import Link from "next/link";
import { useActionState, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  commitMaterialImportAction,
  previewMaterialImportAction,
  type ImportPreviewRow,
  type MaterialImportState,
} from "@/lib/materialImport/actions";
import {
  buildImportTemplate,
  IMPORT_COLUMNS,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
  IMPORT_VALUE_HINTS,
} from "@/lib/materialImport/importer";

type PreviewState = Extract<MaterialImportState, { status: "preview" }>;

const BUTTON = "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
const PRIMARY = "rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-50";

function downloadTemplate() {
  const blob = new Blob([buildImportTemplate()], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "library-import-template.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function RowList({ rows, tone }: { rows: ImportPreviewRow[]; tone: "error" | "duplicate" }) {
  const box = tone === "error" ? "border-rose-200 bg-rose-50" : "border-amber-200 bg-amber-50";
  const text = tone === "error" ? "text-rose-800" : "text-amber-800";
  return (
    <ul className={`flex max-h-80 flex-col gap-2 overflow-y-auto rounded-lg border p-3 ${box}`}>
      {rows.map((row) => (
        <li key={row.line} className="text-sm">
          <p className="font-medium text-slate-900">
            <span className="mr-2 text-xs font-normal text-slate-500">{row.line}번째 줄</span>
            {row.title || "(제목 없음)"}
            {row.year && <span className="ml-1 text-xs text-slate-500">· {row.year}</span>}
          </p>
          <ul className={`mt-0.5 list-disc pl-5 text-xs ${text}`}>
            {row.reasons.map((reason, i) => (
              <li key={i}>{reason}</li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** 미리보기 결과 + 최종 등록. 미리보기가 바뀌면(key) 등록 상태도 새로 시작한다. */
function ImportPreview({ preview, csvText }: { preview: PreviewState; csvText: string }) {
  const [state, commitAction, isCommitting] = useActionState(commitMaterialImportAction, { status: "idle" });
  const [confirming, setConfirming] = useState(false);
  const locked = useRef(false);
  const okRows = preview.rows.filter((r) => r.status === "ok");
  const errorRows = preview.rows.filter((r) => r.status === "error");
  const dupRows = preview.rows.filter((r) => r.status === "duplicate");

  // 연속 클릭으로 같은 등록이 두 번 전송되지 않게 첫 제출 순간 잠근다(서버도 지문으로 다시 막음).
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (locked.current) {
      event.preventDefault();
      return;
    }
    locked.current = true;
  };

  if (state.status === "done") {
    return (
      <section className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-5">
        <h2 className="font-semibold text-emerald-900">
          프로젝트 「{state.projectName}」에 자료 {state.count}건을 등록했습니다.
        </h2>
        {state.skipped > 0 && (
          <p className="text-sm text-emerald-800">오류·중복 {state.skipped}건은 등록하지 않았습니다.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Link href={`/library?project=${encodeURIComponent(state.projectId)}`} className={PRIMARY}>
            라이브러리에서 보기
          </Link>
          <a href="/library/import" className={BUTTON}>
            다른 CSV 등록
          </a>
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <h2 className="font-semibold text-slate-900">3. 미리보기 · 프로젝트 「{preview.projectName}」</h2>
      <dl className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
        {[
          ["전체", preview.counts.total, "bg-slate-50 text-slate-900"],
          ["등록 가능", preview.counts.ok, "bg-emerald-50 text-emerald-800"],
          ["오류", preview.counts.error, "bg-rose-50 text-rose-800"],
          ["중복", preview.counts.duplicate, "bg-amber-50 text-amber-800"],
        ].map(([label, value, cls]) => (
          <div key={label as string} className={`rounded-lg px-3 py-2 ${cls}`}>
            <dt className="text-xs">{label}</dt>
            <dd className="text-xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {preview.unknownColumns.length > 0 && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          알 수 없는 열은 무시합니다: {preview.unknownColumns.join(", ")}
        </p>
      )}

      {errorRows.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-rose-800">오류 {errorRows.length}건 · 등록하지 않음</h3>
          <RowList rows={errorRows} tone="error" />
        </div>
      )}
      {dupRows.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-amber-800">중복 {dupRows.length}건 · 등록하지 않음(기존 자료는 그대로)</h3>
          <RowList rows={dupRows} tone="duplicate" />
        </div>
      )}
      {okRows.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-emerald-800">등록 가능 {okRows.length}건</h3>
          <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">줄</th>
                  <th className="px-3 py-2 font-medium">제목</th>
                  <th className="px-3 py-2 font-medium">저자</th>
                  <th className="px-3 py-2 font-medium">연도</th>
                  <th className="px-3 py-2 font-medium">유형</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {okRows.map((row) => (
                  <tr key={row.line} className="align-top">
                    <td className="px-3 py-2 text-xs text-slate-500">{row.line}</td>
                    <td className="px-3 py-2 text-slate-900">
                      {row.title}
                      {row.warnings.map((w, i) => (
                        <p key={i} className="text-xs text-amber-700">
                          {w}
                        </p>
                      ))}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{row.authors || "-"}</td>
                    <td className="px-3 py-2 text-slate-600">{row.year || "-"}</td>
                    <td className="px-3 py-2 text-slate-600">{row.materialTypeLabel || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-slate-100 pt-4">
        <h2 className="font-semibold text-slate-900">4. 최종 등록</h2>
        {okRows.length === 0 ? (
          <p className="text-sm text-slate-600">등록할 수 있는 자료가 없습니다. CSV를 고친 뒤 다시 올려 주세요.</p>
        ) : !confirming ? (
          <button type="button" onClick={() => setConfirming(true)} className={`${PRIMARY} self-start`}>
            {okRows.length}건 등록하기
          </button>
        ) : (
          <form action={commitAction} onSubmit={onSubmit} className="flex flex-col gap-3 rounded-lg border border-navy-200 bg-navy-50 p-4">
            <p className="text-sm text-navy-950">
              프로젝트 「{preview.projectName}」에 자료 <strong>{okRows.length}건</strong>을 등록합니다.
              {errorRows.length + dupRows.length > 0 && ` 오류·중복 ${errorRows.length + dupRows.length}건은 제외합니다.`}{" "}
              기존 자료는 바뀌지 않으며, 등록 중 오류가 나면 한 건도 저장하지 않습니다.
            </p>
            <input type="hidden" name="projectId" value={preview.projectId} />
            <input type="hidden" name="csvText" value={csvText} />
            <input type="hidden" name="fingerprint" value={preview.fingerprint} />
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={isCommitting} className={PRIMARY}>
                {isCommitting ? "등록하는 중…" : "등록"}
              </button>
              <button type="button" disabled={isCommitting} onClick={() => setConfirming(false)} className={BUTTON}>
                취소
              </button>
            </div>
          </form>
        )}
        {state.status === "error" && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">
            {state.message}
          </div>
        )}
      </div>
    </section>
  );
}

export default function MaterialImport({
  projects,
  initialProjectId,
}: {
  projects: { id: string; name: string }[];
  initialProjectId: string;
}) {
  const [projectId, setProjectId] = useState(initialProjectId);
  const [fileName, setFileName] = useState("");
  const [csvText, setCsvText] = useState("");
  const [fileError, setFileError] = useState("");
  // 미리보기를 요청한 시점의 파일·프로젝트. 이후 바뀌면 이전 미리보기를 숨긴다.
  const [submitted, setSubmitted] = useState({ text: "", projectId: "" });
  const [state, previewAction, isPreviewing] = useActionState(previewMaterialImportAction, { status: "idle" });

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setFileError("");
    setCsvText("");
    setFileName(file?.name ?? "");
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) {
      setFileError("CSV(.csv) 파일만 올릴 수 있습니다.");
      return;
    }
    if (file.size === 0) {
      setFileError("빈 파일입니다.");
      return;
    }
    if (file.size > IMPORT_MAX_BYTES) {
      setFileError(`파일이 너무 큽니다(${Math.ceil(file.size / 1024)}KB). ${Math.floor(IMPORT_MAX_BYTES / 1024)}KB 이하로 나눠서 올리세요.`);
      return;
    }
    const text = await file.text();
    // UTF-8로 읽을 수 없는 글자(엑셀 기본 'CSV'의 CP949 등)가 있으면 깨진 채로 등록하지 않는다.
    if (text.includes("�")) {
      setFileError("UTF-8 형식이 아닌 것 같습니다. 엑셀에서는 '다른 이름으로 저장 → CSV UTF-8(쉼표로 분리)'로 저장해 주세요.");
      return;
    }
    setCsvText(text);
  }

  const showPreview = state.status === "preview" && submitted.text === csvText && submitted.projectId === projectId;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href="/library" className="text-sm text-navy-700 hover:underline">
          ← 라이브러리
        </Link>
        <h1 className="text-2xl font-bold text-slate-900">CSV 일괄 등록</h1>
        <p className="text-sm text-slate-600">
          여러 연구 자료를 CSV 파일로 한 번에 등록합니다. 미리보기에서 오류와 중복을 확인한 뒤, 마지막에 &lsquo;등록&rsquo;을
          눌러야 실제로 저장됩니다.
        </p>
      </div>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="font-semibold text-slate-900">1. 양식 내려받기</h2>
        <p className="text-sm text-slate-600">
          첫 줄(머리글)은 양식 그대로 두고 둘째 줄부터 자료를 한 줄에 하나씩 적습니다. <strong>title(제목)만 필수</strong>
          이며, 한 번에 최대 {IMPORT_MAX_ROWS}건까지 올릴 수 있습니다.
        </p>
        <button type="button" onClick={downloadTemplate} className={`${BUTTON} self-start`}>
          CSV 양식 다운로드
        </button>
        <details className="text-xs text-slate-600">
          <summary className="cursor-pointer font-medium text-slate-700">열 이름과 입력 규칙 보기</summary>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
            <li>열: {IMPORT_COLUMNS.join(", ")}</li>
            <li>year: 2023처럼 네 자리 연도로 시작(2023.5 등도 가능)</li>
            <li>materialType: {IMPORT_VALUE_HINTS.materialType.join(", ")}</li>
            <li>language: {IMPORT_VALUE_HINTS.language.join(", ")}</li>
            <li>status: {IMPORT_VALUE_HINTS.status.join(", ")} · 비우면 &lsquo;수집&rsquo;</li>
            <li>relevance: 1~5 정수 · url: http:// 또는 https://로 시작</li>
            <li>doi: 10.1234/abcd, https://doi.org/10.1234/abcd, doi:10.1234/abcd 모두 가능 · 접두어를 뗀 DOI가 URL과 별도로 저장됩니다.</li>
            <li>상세 서지정보(선택): journalName(학술지명), volume(권), issue(호), pages(페이지), publisher(출판사), publicationPlace(발행지) · 예전 양식(이 열이 없는 파일)도 그대로 올릴 수 있습니다.</li>
            <li>쉼표·줄바꿈·큰따옴표가 들어간 칸은 큰따옴표로 감쌉니다(엑셀에서 저장하면 자동). 파일은 UTF-8로 저장합니다.</li>
          </ul>
        </details>
      </section>

      <form
        action={previewAction}
        onSubmit={() => setSubmitted({ text: csvText, projectId })}
        className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <h2 className="font-semibold text-slate-900">2. 프로젝트와 파일 선택</h2>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">등록할 프로젝트</span>
          <select
            name="projectId"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2"
          >
            <option value="">프로젝트 선택</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">CSV 파일</span>
          <input type="file" accept=".csv,text/csv" onChange={onFile} className="text-sm" />
        </label>
        {fileName && !fileError && csvText && <p className="text-xs text-slate-500">선택한 파일: {fileName}</p>}
        {fileError && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {fileError}
          </p>
        )}
        <input type="hidden" name="csvText" value={csvText} />
        <button type="submit" disabled={!projectId || !csvText || isPreviewing} className={`${PRIMARY} self-start`}>
          {isPreviewing ? "확인하는 중…" : "미리보기"}
        </button>
        <p className="text-xs text-slate-500">미리보기는 파일을 검사만 하며 아무것도 저장하지 않습니다.</p>
        {state.status === "error" && !isPreviewing && submitted.text === csvText && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">
            {state.message}
          </div>
        )}
      </form>

      {showPreview && <ImportPreview key={state.fingerprint + state.projectId} preview={state} csvText={csvText} />}
    </div>
  );
}
