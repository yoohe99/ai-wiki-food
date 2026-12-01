import Link from "next/link";
import type { ReactNode } from "react";
import {
  ChartCard,
  ColumnChart,
  DonutChart,
  EmptyChart,
  StackedBar,
} from "@/components/DashboardCharts";
import {
  AnalysisIcon,
  LibraryIcon,
  ProjectsIcon,
  WriteIcon,
} from "@/components/icons";
import { AI_ANALYSIS_KIND_LABEL } from "@/lib/ai/analysis/schema";
import { computeDashboardStats, TYPE_COLOR, typeLabel } from "@/lib/dashboard";
import { getStore } from "@/lib/storage";
import { requireUser } from "@/lib/auth/dal";
import type { AiAnalysis, ResearchProject, ThesisDocument } from "@/lib/types";

// 저장된 최신 프로젝트·자료로 매 요청마다 통계를 다시 계산한다.
export const dynamic = "force-dynamic";

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatDateShort(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", { month: "short", day: "numeric" });
}

interface HeadlineStat {
  label: string;
  value: number;
  hint: string;
  href: string;
}

interface QuickAction {
  label: string;
  desc: string;
  href: string;
  icon: (props: { className?: string }) => ReactNode;
}

type ActivityKind = "project" | "material" | "thesis" | "analysis";

interface ActivityItem {
  kind: ActivityKind;
  title: string;
  subtitle: string;
  date: string;
  href: string;
}

const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  project: "프로젝트",
  material: "자료",
  thesis: "논문",
  analysis: "AI 분석",
};

export default async function DashboardPage() {
  const user = await requireUser(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  const store = getStore();
  const [projects, materials, aiAnalyses] = await Promise.all([
    store.listProjects(),
    store.listAllMaterials(),
    store.listAiAnalyses(),
  ]);
  // 논문은 프로젝트당 1건이라 목록 API가 따로 없다. 프로젝트 수가 많지 않은 구조이므로
  // 기존 getThesis를 프로젝트별로 병렬 호출해 모은다(새 저장소 API를 만들지 않음).
  const theses = await Promise.all(projects.map((p) => store.getThesis(p.id)));
  const thesesByProject = new Map<string, ThesisDocument>();
  const projectById = new Map<string, ResearchProject>();
  projects.forEach((p) => projectById.set(p.id, p));
  theses.forEach((thesis) => {
    if (thesis) thesesByProject.set(thesis.projectId, thesis);
  });

  const stats = computeDashboardStats(projects, materials);
  const hasMaterials = stats.totals.materials > 0;
  const completedAnalyses = aiAnalyses.filter((a) => a.status === "completed");

  const headline: HeadlineStat[] = [
    { label: "전체 연구 자료", value: stats.totals.materials, hint: "등록된 모든 연구 자료", href: "/library" },
    { label: "진행 중인 프로젝트", value: projects.length, hint: "생성된 연구 프로젝트", href: "/projects" },
    {
      label: "작성 중인 논문",
      value: thesesByProject.size,
      hint: "표지·장절을 한 번이라도 저장한 논문",
      href: "/projects",
    },
    {
      label: "AI 분석 완료",
      value: completedAnalyses.length,
      hint: `전체 요청 ${aiAnalyses.length}건 중 완료`,
      href: "/analysis",
    },
  ];

  const quickActions: QuickAction[] = [
    { label: "새 프로젝트 만들기", desc: "연구 주제와 목표를 등록합니다", href: "/projects/new", icon: ProjectsIcon },
    { label: "연구 자료 등록", desc: "프로젝트에 논문·자료를 추가합니다", href: "/projects", icon: LibraryIcon },
    { label: "논문 작성", desc: "장·절을 쓰고 HWPX로 내려받습니다", href: "/projects", icon: WriteIcon },
    { label: "AI 분석 시작", desc: "등록된 자료를 근거로 분석합니다", href: "/analysis", icon: AnalysisIcon },
  ];

  // 서로 다른 4가지 기록(프로젝트·자료·논문·AI 분석)을 시간순 하나의 목록으로 합친다.
  const activity: ActivityItem[] = [
    ...projects.map<ActivityItem>((p) => ({
      kind: "project",
      title: p.name,
      subtitle: p.topic || "주제 미입력",
      date: p.updatedAt ?? p.createdAt,
      href: `/projects/${p.id}`,
    })),
    ...stats.recent.map<ActivityItem>((m) => ({
      kind: "material",
      title: m.title || "(제목 없음)",
      subtitle: m.projectName ? `${m.projectName} · ${typeLabel(m.materialType ?? "unspecified")}` : typeLabel(m.materialType ?? "unspecified"),
      date: m.createdAt,
      href: `/library?open=${encodeURIComponent(m.id)}`,
    })),
    ...Array.from(thesesByProject.values()).map<ActivityItem>((t) => ({
      kind: "thesis",
      title: t.title?.trim() || "(제목 미입력)",
      subtitle: projectById.get(t.projectId)?.name ?? "프로젝트",
      date: t.updatedAt,
      href: `/projects/${t.projectId}/thesis`,
    })),
    ...aiAnalyses.map<ActivityItem>((a: AiAnalysis) => ({
      kind: "analysis",
      title: a.title || AI_ANALYSIS_KIND_LABEL[a.kind],
      subtitle: a.projectId ? (projectById.get(a.projectId)?.name ?? "전체 자료") : "전체 자료",
      date: a.updatedAt || a.createdAt,
      href: "/analysis",
    })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="text-meta">{formatDate(new Date().toISOString())}</p>
        <h1 className="text-page-title mt-1">
          {user.displayName || user.email ? `${user.displayName || user.email}님, 안녕하세요` : "대시보드"}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          현재 연구 진행 상황과 다음에 할 일을 한눈에 확인하세요.
        </p>
      </div>

      <section aria-label="핵심 지표" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {headline.map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-navy-300"
          >
            <p className="text-meta">{card.label}</p>
            <p className="text-3xl font-bold tabular-nums text-navy-950">{card.value.toLocaleString("ko-KR")}</p>
            <p className="text-meta">{card.hint}</p>
          </Link>
        ))}
      </section>

      <section aria-label="빠른 실행" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.label}
              href={action.href}
              className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-navy-300 hover:bg-navy-50/40"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-700">
                <Icon className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-navy-950">{action.label}</span>
                <span className="mt-0.5 block text-xs leading-snug text-slate-500">{action.desc}</span>
              </span>
            </Link>
          );
        })}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-section-title">최근 활동</h2>
        {activity.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            아직 활동 기록이 없습니다. 위의 빠른 실행에서 시작해 보세요.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {activity.map((item, index) => (
              <li key={`${item.kind}-${index}`} className="flex items-center gap-4 px-5 py-3.5">
                <span className="w-16 shrink-0 text-meta">{ACTIVITY_LABEL[item.kind]}</span>
                <Link href={item.href} className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-navy-950 hover:text-navy-700">{item.title}</p>
                  <p className="truncate text-xs text-slate-500">{item.subtitle}</p>
                </Link>
                <span className="shrink-0 text-meta">{formatDateShort(item.date)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="자료 유형별 분포" description="유형을 고르지 않은 자료는 '유형 미지정'으로 따로 셉니다.">
          {hasMaterials ? (
            <DonutChart
              centerLabel="전체 자료"
              data={stats.byType.map((d) => ({ ...d, color: TYPE_COLOR[d.key] }))}
            />
          ) : (
            <EmptyChart message="아직 등록된 자료가 없습니다." />
          )}
        </ChartCard>

        <ChartCard
          title="발행 연도별 자료 수"
          description={
            stats.noYear > 0
              ? `발행 연도가 없는 자료 ${stats.noYear}건은 차트에서 제외했습니다.`
              : "발행 연도의 앞 네 자리를 기준으로 셉니다."
          }
        >
          {stats.byYear.length > 0 ? (
            <ColumnChart ariaLabel="발행 연도별 자료 수" data={stats.byYear} />
          ) : (
            <EmptyChart
              message={hasMaterials ? "발행 연도가 적힌 자료가 없습니다." : "아직 등록된 자료가 없습니다."}
            />
          )}
        </ChartCard>

        <ChartCard title="연구 상태별 자료 수" description="수집 → 검토 중 → 활용 예정 → 인용 완료">
          {hasMaterials ? (
            <ColumnChart ariaLabel="연구 상태별 자료 수" data={stats.byStatus} />
          ) : (
            <EmptyChart message="아직 등록된 자료가 없습니다." />
          )}
        </ChartCard>

        <ChartCard
          title="연구 관련도 분포"
          description={
            stats.unrated > 0
              ? `관련도를 매기지 않은 자료 ${stats.unrated}건은 어느 점수에도 넣지 않고 따로 셉니다.`
              : "5점일수록 내 연구와 밀접한 자료입니다."
          }
        >
          {hasMaterials ? (
            <ColumnChart ariaLabel="연구 관련도별 자료 수" data={stats.byRelevance} />
          ) : (
            <EmptyChart message="아직 등록된 자료가 없습니다." />
          )}
        </ChartCard>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-section-title">프로젝트별 연구 현황</h2>
        {stats.projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            아직 생성된 연구 프로젝트가 없습니다.{" "}
            <Link href="/projects/new" className="font-semibold text-navy-700 hover:underline">
              새 프로젝트 만들기
            </Link>
          </div>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {stats.projects.map((project) => (
              <li key={project.id}>
                <Link
                  href={`/projects/${project.id}`}
                  className="flex h-full flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-navy-300"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="truncate font-semibold text-navy-950">{project.name}</h3>
                    <span className="shrink-0 text-sm text-slate-600">
                      자료 <span className="font-bold text-navy-950">{project.materialCount}</span>건
                    </span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <StackedBar
                      data={project.byType.map((d) => ({ ...d, color: TYPE_COLOR[d.key] }))}
                    />
                    <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
                      {project.byType.length === 0 ? (
                        <span className="text-slate-500">등록된 자료 없음</span>
                      ) : (
                        project.byType.map((d) => (
                          <span key={d.key} className="inline-flex items-center gap-1">
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 rounded-sm"
                              style={{ backgroundColor: TYPE_COLOR[d.key] }}
                            />
                            {typeLabel(d.key)} {d.count}
                          </span>
                        ))
                      )}
                    </p>
                  </div>
                  <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                    <dt className="text-slate-500">최근 자료 등록</dt>
                    <dd className="text-slate-600">
                      {project.latestMaterialAt ? formatDate(project.latestMaterialAt) : "없음"}
                    </dd>
                    <dt className="text-slate-500">생성일</dt>
                    <dd className="text-slate-600">{formatDate(project.createdAt)}</dd>
                    <dt className="text-slate-500">수정일</dt>
                    <dd className="text-slate-600">
                      {project.updatedAt ? formatDate(project.updatedAt) : "수정 기록 없음"}
                    </dd>
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
