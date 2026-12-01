"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  disconnectMyDriveAction,
  getPickerSessionAction,
  importDriveFileAction,
} from "@/lib/googleDrive/importActions";
import type { DriveImportOutcome } from "@/lib/googleDrive/importFiles";

// 자료실 › Google Drive 가져오기 화면.
// Picker(Google이 그리는 파일 선택 창)에서 사용자가 직접 고른 파일만 가져온다(drive.file 권한).
// Picker용 access token은 창을 여는 동안만 메모리에 두고 저장하지 않는다.

const MAX_SELECT = 20;
const PICKER_SCRIPT = "https://apis.google.com/js/api.js";

interface PickedFile {
  id: string;
  name: string;
  mimeType: string;
  lastEditedUtc: number | null;
  sizeBytes: number | null;
}

type RowState =
  | { phase: "waiting" }
  | { phase: "importing" }
  | { phase: "result"; outcome: DriveImportOutcome };

/* eslint-disable @typescript-eslint/no-explicit-any */
let pickerLoading: Promise<any> | null = null;
function loadPicker(): Promise<any> {
  if (pickerLoading) return pickerLoading;
  pickerLoading = new Promise((resolve, reject) => {
    const w = window as any;
    const ready = () => w.gapi.load("picker", { callback: () => resolve(w.google.picker), onerror: reject });
    if (w.gapi?.load) return ready();
    const script = document.createElement("script");
    script.src = PICKER_SCRIPT;
    script.async = true;
    script.onload = ready;
    script.onerror = () => {
      pickerLoading = null;
      reject(new Error("Picker 스크립트를 불러오지 못했습니다."));
    };
    document.head.appendChild(script);
  });
  return pickerLoading;
}

function typeLabel(name: string, mime: string): string {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext && ["pdf", "docx", "doc", "hwpx"].includes(ext)) return ext.toUpperCase();
  if (mime === "application/pdf") return "PDF";
  return ext ? ext.toUpperCase() : "기타";
}

function formatDate(ms: number | null): string {
  if (!ms) return "-";
  return new Date(ms).toLocaleDateString("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit" });
}

function formatSize(bytes: number | null): string {
  if (bytes === null || Number.isNaN(bytes)) return "-";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

export default function DriveImportPanel({
  connected,
  email,
  ready,
  notReadyMessage,
}: {
  connected: boolean;
  email: string | null;
  ready: boolean;
  notReadyMessage: string | null;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<PickedFile[]>([]);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [opening, setOpening] = useState(false);
  const [running, setRunning] = useState(false);
  const [disconnecting, startDisconnect] = useTransition();

  async function openPicker(startInAiWiki: boolean) {
    setMessage(null);
    setOpening(true);
    try {
      const session = await getPickerSessionAction(startInAiWiki);
      if (!session.ok) {
        setMessage({ tone: "error", text: session.message });
        if (session.reconnect) router.refresh();
        return;
      }
      const picker = await loadPicker();
      const filtered = new picker.DocsView(picker.ViewId.DOCS)
        .setIncludeFolders(true)
        .setSelectFolderEnabled(false)
        .setMimeTypes(session.mimeTypes.join(","))
        .setMode(picker.DocsViewMode.LIST);
      if (session.parentFolderId) filtered.setParent(session.parentFolderId);
      // HWPX는 Drive가 다른 형식으로 표시하는 경우가 있어 "모든 파일" 보기도 둔다(서버가 형식을 다시 확인).
      const all = new picker.DocsView(picker.ViewId.DOCS)
        .setIncludeFolders(true)
        .setSelectFolderEnabled(false)
        .setMode(picker.DocsViewMode.LIST);
      if (session.parentFolderId) all.setParent(session.parentFolderId);
      let builder = new picker.PickerBuilder()
        .addView(filtered)
        .addView(all)
        .enableFeature(picker.Feature.MULTISELECT_ENABLED)
        .setMaxItems(MAX_SELECT)
        .setOAuthToken(session.accessToken)
        .setDeveloperKey(session.apiKey)
        .setAppId(session.appId)
        .setLocale("ko")
        .setTitle("AI-WIKI로 가져올 파일 선택 (최대 20개)")
        .setCallback((data: any) => {
          if (data[picker.Response.ACTION] !== picker.Action.PICKED) return;
          const docs: any[] = data[picker.Response.DOCUMENTS] ?? [];
          const files: PickedFile[] = docs
            .filter((d) => d[picker.Document.MIME_TYPE] !== "application/vnd.google-apps.folder")
            .map((d) => ({
              id: String(d[picker.Document.ID]),
              name: String(d[picker.Document.NAME] ?? ""),
              mimeType: String(d[picker.Document.MIME_TYPE] ?? ""),
              lastEditedUtc: typeof d[picker.Document.LAST_EDITED_UTC] === "number" ? d[picker.Document.LAST_EDITED_UTC] : null,
              sizeBytes: d.sizeBytes !== undefined ? Number(d.sizeBytes) : null,
            }));
          setPicked((prev) => {
            const map = new Map(prev.map((f) => [f.id, f]));
            for (const f of files) map.set(f.id, f);
            return [...map.values()].slice(0, MAX_SELECT);
          });
          if (files.length < docs.length) {
            setMessage({ tone: "info", text: "폴더는 가져올 수 없어 제외했습니다. 폴더를 열어 안의 파일을 선택해 주세요." });
          }
        });
      if (session.parentFolderId) {
        // AI-WIKI 폴더로 바로 올리기(올린 파일은 곧바로 가져올 수 있다).
        builder = builder.addView(new picker.DocsUploadView().setParent(session.parentFolderId));
      }
      builder.build().setVisible(true);
    } catch {
      setMessage({ tone: "error", text: "Google Picker를 열지 못했습니다. 팝업·스크립트 차단을 확인해 주세요." });
    } finally {
      setOpening(false);
    }
  }

  async function runImport(ids: string[]) {
    if (ids.length === 0) return;
    setRunning(true);
    setRows((prev) => ({ ...prev, ...Object.fromEntries(ids.map((id) => [id, { phase: "waiting" } as RowState])) }));
    let anyDone = false;
    for (const id of ids) {
      setRows((prev) => ({ ...prev, [id]: { phase: "importing" } }));
      let outcome: DriveImportOutcome;
      try {
        outcome = await importDriveFileAction(id);
      } catch {
        outcome = { status: "failed", fileId: id, fileName: "", message: "서버에 연결하지 못했습니다. 다시 시도해 주세요." };
      }
      if (outcome.status === "done") anyDone = true;
      setRows((prev) => ({ ...prev, [id]: { phase: "result", outcome } }));
    }
    setRunning(false);
    if (anyDone) router.refresh();
  }

  const pending = picked.filter((f) => {
    const r = rows[f.id];
    return !r || (r.phase === "result" && r.outcome.status === "failed");
  });
  const failedIds = picked
    .filter((f) => {
      const r = rows[f.id];
      return r?.phase === "result" && r.outcome.status === "failed";
    })
    .map((f) => f.id);
  const counts = picked.reduce(
    (acc, f) => {
      const r = rows[f.id];
      if (r?.phase === "result") acc[r.outcome.status] += 1;
      return acc;
    },
    { done: 0, duplicate: 0, failed: 0 }
  );

  const btn = "rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const primary = `${btn} bg-[#172b4d] text-white hover:bg-[#1e3152]`;
  const secondary = `${btn} border border-slate-300 bg-white text-[#172b4d] hover:bg-slate-50`;

  if (!ready) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <p className="text-sm text-slate-600">{notReadyMessage}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-700">
            연결 상태:{" "}
            {connected ? (
              <span className="font-semibold text-[#172b4d]">연결됨{email ? ` · ${email}` : ""}</span>
            ) : (
              <span className="text-slate-500">연결 안 됨</span>
            )}
          </p>
          {connected && (
            <button
              type="button"
              disabled={disconnecting || running}
              onClick={() =>
                startDisconnect(async () => {
                  const res = await disconnectMyDriveAction();
                  setMessage({ tone: res.status === "error" ? "error" : "info", text: res.message });
                  setPicked([]);
                  setRows({});
                  router.refresh();
                })
              }
              className="text-sm text-slate-500 underline-offset-2 hover:text-rose-700 hover:underline disabled:opacity-50"
            >
              {disconnecting ? "해제 중..." : "연결 해제"}
            </button>
          )}
        </div>

        {connected ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primary} disabled={opening || running} onClick={() => openPicker(false)}>
              {opening ? "여는 중..." : "Drive에서 파일 가져오기"}
            </button>
            <button type="button" className={secondary} disabled={opening || running} onClick={() => openPicker(true)}>
              AI-WIKI 폴더 열기
            </button>
          </div>
        ) : (
          <div>
            <a href="/api/auth/google/login?returnTo=/library/drive" className={`inline-block ${primary}`}>
              Google Drive 연결
            </a>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              AI-WIKI 로그인과 별도로 Drive 접근을 허용합니다. 권한은 &lsquo;직접 선택한 파일만&rsquo;(drive.file)이며, Drive 원본은
              이동·수정·삭제하지 않습니다.
            </p>
          </div>
        )}

        <p className="text-xs leading-relaxed text-slate-500">
          폴더를 열어 PDF·DOCX·DOC·HWPX 파일을 고르세요(한 번에 최대 {MAX_SELECT}개, 파일당 20MB). 폴더만 선택해서는 안의
          파일을 가져올 수 없습니다. &lsquo;AI-WIKI 폴더 열기&rsquo;는 Drive에 AI-WIKI 폴더를 만들고(없을 때만) 그 폴더에서 시작하며,
          그 화면에서 파일을 바로 올릴 수도 있습니다.
        </p>

        {message && (
          <p
            role="status"
            className={`rounded-lg px-3 py-2 text-sm ${
              message.tone === "error" ? "bg-rose-50 text-rose-800" : "bg-slate-50 text-slate-700"
            }`}
          >
            {message.text}
          </p>
        )}
      </section>

      {picked.length > 0 && (
        <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#172b4d]">선택한 파일 {picked.length}개</h2>
            <p className="text-xs text-slate-500">
              성공 {counts.done} · 중복 {counts.duplicate} · 실패 {counts.failed}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">파일명</th>
                  <th className="py-2 pr-3 font-medium">형식</th>
                  <th className="py-2 pr-3 font-medium">수정일</th>
                  <th className="py-2 pr-3 font-medium">크기</th>
                  <th className="py-2 font-medium">상태</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {picked.map((f) => {
                  const r = rows[f.id];
                  return (
                    <tr key={f.id} className="align-top">
                      <td className="max-w-[260px] break-words py-2.5 pr-3 text-slate-800">{f.name}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{typeLabel(f.name, f.mimeType)}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{formatDate(f.lastEditedUtc)}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{formatSize(f.sizeBytes)}</td>
                      <td className="py-2.5 text-slate-700">
                        {!r && <span className="text-slate-500">대기</span>}
                        {r?.phase === "waiting" && <span className="text-slate-500">순서 대기</span>}
                        {r?.phase === "importing" && <span className="text-[#172b4d]">가져오는 중...</span>}
                        {r?.phase === "result" && r.outcome.status === "done" && (
                          <span className="text-emerald-700">
                            완료 ·{" "}
                            <Link href={`/library?open=${encodeURIComponent(r.outcome.materialId)}`} className="underline">
                              자료실에서 보기
                            </Link>
                            {r.outcome.note && <span className="block text-xs text-amber-700">{r.outcome.note}</span>}
                          </span>
                        )}
                        {r?.phase === "result" && r.outcome.status === "duplicate" && (
                          <span className="text-amber-700">중복 · {r.outcome.message}</span>
                        )}
                        {r?.phase === "result" && r.outcome.status === "failed" && (
                          <span className="text-rose-700">실패 · {r.outcome.message}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primary}
              disabled={running || pending.length === 0}
              onClick={() => runImport(pending.map((f) => f.id))}
            >
              {running ? "가져오는 중..." : `선택한 파일 가져오기 (${pending.length})`}
            </button>
            {failedIds.length > 0 && !running && (
              <button type="button" className={secondary} onClick={() => runImport(failedIds)}>
                실패한 파일 다시 시도
              </button>
            )}
            <button
              type="button"
              className={secondary}
              disabled={running}
              onClick={() => {
                setPicked([]);
                setRows({});
              }}
            >
              목록 비우기
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */
