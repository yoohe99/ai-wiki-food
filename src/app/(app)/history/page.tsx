import Link from "next/link";
import { getStore } from "@/lib/storage";
import type { ProvisioningLogEntry } from "@/lib/types";
import { requireAdmin } from "@/lib/auth/dal";

// 최신 이력을 매 요청마다 읽어야 하므로 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

const PROVIDER_LABEL: Record<string, string> = {
  obsidian: "옵시디언",
  "google-drive": "Google Drive",
};

const STATUS_LABEL: Record<string, string> = {
  success: "성공",
  failed: "실패",
  skipped: "건너뜀",
};

const STATUS_COLOR: Record<string, string> = {
  success: "text-emerald-700",
  failed: "text-rose-700",
  skipped: "text-amber-700",
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * 같은 프로젝트+연동 서비스 조합에서 몇 번째 시도인지 계산해
 * "최초 실행"/"재시도"를 구분하는 라벨을 만든다.
 * 저장된 이력 데이터 자체는 전혀 수정하지 않고, 화면 표시용으로만 계산한다.
 */
function buildAttemptLabels(
  log: ProvisioningLogEntry[]
): Map<string, string> {
  const groupKey = (entry: ProvisioningLogEntry) =>
    `${entry.projectId}::${entry.provider}`;

  const ascending = [...log].sort((a, b) =>
    a.attemptedAt.localeCompare(b.attemptedAt)
  );

  const counters = new Map<string, number>();
  const labels = new Map<string, string>();

  for (const entry of ascending) {
    const key = groupKey(entry);
    const count = (counters.get(key) ?? 0) + 1;
    counters.set(key, count);
    labels.set(entry.id, count === 1 ? "최초 실행" : `재시도 ${count - 1}`);
  }

  return labels;
}

export default async function HistoryPage() {
  await requireAdmin(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const store = getStore();
  const [log, projects] = await Promise.all([
    store.listProvisioningLog(),
    store.listProjects(),
  ]);
  // 삭제된 프로젝트의 이력은 기록으로 남기되, 열 수 없으므로 링크를 걸지 않는다.
  const existingProjectIds = new Set(projects.map((project) => project.id));
  const attemptLabels = buildAttemptLabels(log);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-page-title">생성 이력</h1>
        <p className="mt-1 text-sm text-slate-600">
          새 연구 프로젝트를 만들 때 옵시디언/Google Drive 폴더를 자동으로
          준비한 기록입니다. 프로젝트 상세 화면에서 다시 시도한 기록도 함께
          표시됩니다.
        </p>
      </div>

      {log.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          아직 폴더 자동 생성 이력이 없습니다. 새 프로젝트를 만들면 여기에
          기록됩니다.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[880px] table-fixed text-left text-sm">
            <colgroup>
              <col className="w-40" />
              <col className="w-48" />
              <col className="w-36" />
              <col className="w-24" />
              <col />
            </colgroup>
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="whitespace-nowrap px-4 py-3">시각</th>
                <th className="px-4 py-3">프로젝트</th>
                <th className="px-4 py-3">연동 / 실행 구분</th>
                <th className="whitespace-nowrap px-4 py-3">상태</th>
                <th className="px-4 py-3">저장 위치 / 메시지</th>
              </tr>
            </thead>
            <tbody>
              {log.map((entry) => (
                <tr
                  key={entry.id}
                  className="border-b border-slate-100 align-top last:border-0"
                >
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                    {formatDateTime(entry.attemptedAt)}
                  </td>
                  <td className="px-4 py-3">
                    {existingProjectIds.has(entry.projectId) ? (
                      <Link
                        href={`/projects/${entry.projectId}`}
                        title={entry.projectName}
                        className="block truncate font-medium text-navy-700 hover:underline"
                      >
                        {entry.projectName}
                      </Link>
                    ) : (
                      <span
                        title={entry.projectName}
                        className="block truncate text-slate-400"
                      >
                        {entry.projectName}{" "}
                        <span className="text-xs">(삭제됨)</span>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="whitespace-nowrap text-slate-700">
                      {PROVIDER_LABEL[entry.provider] ?? entry.provider}
                    </div>
                    <div className="mt-0.5 whitespace-nowrap text-xs text-slate-400">
                      {attemptLabels.get(entry.id)}
                    </div>
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-3 font-semibold ${
                      STATUS_COLOR[entry.status] ?? "text-slate-500"
                    }`}
                  >
                    {STATUS_LABEL[entry.status] ?? entry.status}
                  </td>
                  <td className="break-words px-4 py-3 text-xs text-slate-500">
                    {entry.location && (
                      <div className="break-all font-mono">
                        {entry.location}
                      </div>
                    )}
                    <div className="mt-0.5">{entry.message}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
