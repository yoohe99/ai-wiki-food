"use client";

import { useActionState, useState } from "react";
import {
  executeMigrationAction,
  previewMigrationAction,
  verifyMigrationAction,
} from "@/lib/migration/actions";
import { MIGRATION_IDLE, type MigrationActionState } from "@/lib/migration/state";
import type { TableReport, VerifyReport } from "@/lib/migration/service";

function SourceLine({ source }: { source: { sha256: string; bytes: number; modifiedAt: string } }) {
  return (
    <p className="text-xs text-slate-500">
      원본 data/db.json · {source.bytes.toLocaleString()}바이트 · 수정 {new Date(source.modifiedAt).toLocaleString("ko-KR")} · 지문{" "}
      <code>{source.sha256}</code>
    </p>
  );
}

function ReportTable({ reports, showInserted }: { reports: TableReport[]; showInserted?: boolean }) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-xs text-slate-500">
        <tr>
          <th className="py-1">항목</th>
          <th>원본</th>
          <th>이미 있음(같음)</th>
          <th>이미 있음(내용 다름)</th>
          <th>{showInserted ? "넣음" : "넣을 건수"}</th>
        </tr>
      </thead>
      <tbody>
        {reports.map((r) => (
          <tr key={r.table} className="border-t border-slate-100">
            <td className="py-1 font-medium">{r.label}</td>
            <td>{r.source}</td>
            <td>{r.existingSame}</td>
            <td className={r.existingDifferent ? "font-semibold text-rose-700" : ""}>
              {r.existingDifferent}
              {r.differentKeys.length > 0 && <span className="block text-xs">{r.differentKeys.join(", ")}</span>}
            </td>
            <td>{showInserted ? (r.inserted ?? 0) : r.toInsert}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function VerifyTable({ verify }: { verify: VerifyReport[] }) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-xs text-slate-500">
        <tr>
          <th className="py-1">항목</th>
          <th>원본</th>
          <th>DB에 있음</th>
          <th>내용 일치</th>
          <th>결과</th>
        </tr>
      </thead>
      <tbody>
        {verify.map((v) => (
          <tr key={v.table} className="border-t border-slate-100 align-top">
            <td className="py-1 font-medium">{v.label}</td>
            <td>{v.source}</td>
            <td>{v.found}</td>
            <td>{v.matched}</td>
            <td className={v.ok ? "text-emerald-700" : "font-semibold text-rose-700"}>
              {v.ok ? "일치" : "불일치"}
              {v.missingKeys.length > 0 && <span className="block text-xs">없음: {v.missingKeys.join(", ")}</span>}
              {v.mismatchedKeys.length > 0 && <span className="block text-xs">내용 다름: {v.mismatchedKeys.join(", ")}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Result({ state }: { state: MigrationActionState }) {
  if (state.status === "idle") return null;
  if (state.status === "error") {
    return <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{state.message}</div>;
  }
  if (state.status === "preview") {
    return (
      <div className="flex flex-col gap-3">
        <SourceLine source={state.source} />
        <ReportTable reports={state.reports} />
        {state.issues.length > 0 ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            원본 문제 {state.issues.length}건 — 고치기 전에는 실행할 수 없습니다.
            <ul className="mt-1 list-disc pl-5">
              {state.issues.slice(0, 20).map((i, k) => (
                <li key={k}>
                  {i.table} · {i.key}: {i.message}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-emerald-700">원본 검사 통과. 이미 있는 항목은 건너뛰고 없는 항목만 넣습니다.</p>
        )}
      </div>
    );
  }
  const verify = state.status === "verified" ? state.verify : state.verify;
  return (
    <div className="flex flex-col gap-3">
      <SourceLine source={state.source} />
      {state.status === "executed" && <ReportTable reports={state.reports} showInserted />}
      {state.status === "executed" && state.failed && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {state.failed.label} 단계에서 멈췄습니다: {state.failed.message} 원인을 해결한 뒤 다시 실행하면 이미 들어간 항목은 건너뜁니다.
        </div>
      )}
      {verify && <VerifyTable verify={verify} />}
      {verify && (
        <p className={`text-sm font-semibold ${state.allVerified ? "text-emerald-700" : "text-rose-700"}`}>
          {state.allVerified ? "검증 통과: 모든 레코드가 DB에 있고 내용 지문이 같습니다." : "검증 실패: 위 불일치 항목을 확인하세요."}
        </p>
      )}
    </div>
  );
}

export default function MigrationPanel() {
  const [preview, runPreview, previewPending] = useActionState(previewMigrationAction, MIGRATION_IDLE);
  const [executed, runExecute, executePending] = useActionState(executeMigrationAction, MIGRATION_IDLE);
  const [verified, runVerify, verifyPending] = useActionState(verifyMigrationAction, MIGRATION_IDLE);
  const [confirm, setConfirm] = useState(false);
  const pending = previewPending || executePending || verifyPending;
  const ready = preview.status === "preview" && preview.canExecute;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-900">1. 미리보기(DB를 바꾸지 않음)</h2>
        <form action={runPreview}>
          <button type="submit" disabled={pending} className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {previewPending ? "확인 중…" : "미리보기"}
          </button>
        </form>
        <Result state={preview} />
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-900">2. 이전 실행</h2>
        <p className="text-sm text-slate-600">
          순서: 프로젝트 → 연구 자료 → 생성 이력 → 논문 → AI 분석. 이미 있는 ID는 건너뛰고(덮어쓰지 않음), 논문·AI 분석의 소유자는
          지금 로그인한 최초 관리자입니다. 원본 data/db.json은 읽기만 합니다.
        </p>
        <form action={runExecute} className="flex flex-col gap-3">
          <input type="hidden" name="sourceHash" value={preview.status === "preview" ? preview.source.sha256 : ""} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="confirm" value="yes" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} disabled={!ready} />
            미리보기 결과를 확인했고, 이 내용으로 개발용 Supabase DB에 이전합니다.
          </label>
          <button
            type="submit"
            disabled={pending || !ready || !confirm}
            className="w-fit rounded-lg bg-navy-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {executePending ? "이전 중…" : "이전 실행"}
          </button>
          {!ready && <p className="text-xs text-slate-500">먼저 미리보기를 실행하고 원본 검사를 통과해야 합니다.</p>}
        </form>
        <Result state={executed} />
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-900">3. 검증(DB를 바꾸지 않음)</h2>
        <p className="text-sm text-slate-600">원본 레코드마다 DB에 있는지와 레코드별 내용 지문(해시)이 같은지 비교합니다.</p>
        <form action={runVerify}>
          <button type="submit" disabled={pending} className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {verifyPending ? "검증 중…" : "검증"}
          </button>
        </form>
        <Result state={verified} />
      </section>
    </div>
  );
}
