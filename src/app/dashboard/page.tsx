import Link from "next/link";
import {
  ChartCard,
  ColumnChart,
  DonutChart,
  EmptyChart,
  StackedBar,
} from "@/components/DashboardCharts";
import { computeDashboardStats, TYPE_COLOR, typeLabel } from "@/lib/dashboard";
import { getStore } from "@/lib/storage";

// 저장된 최신 프로젝트·자료로 매 요청마다 통계를 다시 계산한다.
export const dynamic = "force-dynamic";

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

interface StatCard {
  label: string;
  value: number;
  hint: string;
  href?: string; // 누르면 라이브러리에서 해당 조건으로 보기
}

export default async function DashboardPage() {
  const store = getStore();
  const [projects, materials] = await Promise.all([
    store.listProjects(),
    store.listAllMaterials(),
  ]);
  const stats = computeDashboardStats(projects, materials);
  const { totals } = stats;
  const hasMaterials = totals.materials > 0;

  const cards: StatCard[] = [
    { label: "전체 프로젝트", value: totals.projects, hint: "진행 중인 연구 프로젝트", href: "/projects" },
    { label: "전체 연구 자료", value: totals.materials, hint: "모든 프로젝트의 자료", href: "/library" },
    { label: "학술논문", value: totals.journalArticles, hint: "자료 유형: 학술논문", href: "/library?type=journal-article" },
    { label: "뉴스 기사", value: totals.news, hint: "자료 유형: 뉴스 기사", href: "/library?type=news" },
    { label: "도서 및 기타", value: totals.booksAndOthers, hint: "학위논문·도서·보고서·웹·영상·기타·유형 미지정" },
    { label: "검토 중", value: totals.reviewing, hint: "연구 상태: 검토 중", href: "/library?status=reviewing" },
    { label: "인용 완료", value: totals.cited, hint: "연구 상태: 인용 완료", href: "/library?status=cited" },
  ];

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">대시보드</h1>
        <p className="mt-1 text-sm text-slate-600">
          연구 프로젝트와 자료가 어떤 종류이고 어떤 단계에 있는지 한눈에 봅니다.
        </p>
      </div>

      <section aria-label="전체 통계" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {cards.map((card) => {
          const body = (
            <>
              <p className="text-xs font-medium text-slate-500">{card.label}</p>
              <p className="mt-1 text-3xl font-bold text-slate-900">
                {card.value.toLocaleString("ko-KR")}
              </p>
              <p className="mt-1 text-[11px] leading-snug text-slate-400">{card.hint}</p>
            </>
          );
          const className =
            "flex h-full flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
          return card.href ? (
            <Link
              key={card.label}
              href={card.href}
              className={`${className} transition-shadow hover:shadow-md`}
            >
              {body}
            </Link>
          ) : (
            <div key={card.label} className={className}>
              {body}
            </div>
          );
        })}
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
        <h2 className="text-xl font-semibold text-slate-900">프로젝트별 연구 현황</h2>
        {stats.projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            아직 생성된 연구 프로젝트가 없습니다.{" "}
            <Link href="/projects/new" className="font-semibold text-indigo-600 hover:underline">
              새 프로젝트 만들기
            </Link>
          </div>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {stats.projects.map((project) => (
              <li key={project.id}>
                <Link
                  href={`/projects/${project.id}`}
                  className="flex h-full flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="truncate font-semibold text-slate-900">{project.name}</h3>
                    <span className="shrink-0 text-sm text-slate-600">
                      자료 <span className="font-bold text-slate-900">{project.materialCount}</span>건
                    </span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <StackedBar
                      data={project.byType.map((d) => ({ ...d, color: TYPE_COLOR[d.key] }))}
                    />
                    <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
                      {project.byType.length === 0 ? (
                        <span className="text-slate-400">등록된 자료 없음</span>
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
                    <dt className="text-slate-400">최근 자료 등록</dt>
                    <dd className="text-slate-600">
                      {project.latestMaterialAt ? formatDate(project.latestMaterialAt) : "없음"}
                    </dd>
                    <dt className="text-slate-400">생성일</dt>
                    <dd className="text-slate-600">{formatDate(project.createdAt)}</dd>
                    <dt className="text-slate-400">수정일</dt>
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

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold text-slate-900">최근 등록 자료</h2>
          {hasMaterials && (
            <Link href="/library" className="text-sm font-medium text-indigo-600 hover:underline">
              라이브러리에서 모두 보기 →
            </Link>
          )}
        </div>
        {stats.recent.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            아직 등록된 자료가 없습니다. 프로젝트에서 &lsquo;새 연구 자료 등록&rsquo;으로 첫 자료를
            넣어 보세요.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
            {stats.recent.map((m) => (
              <li key={m.id} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/library?open=${encodeURIComponent(m.id)}`}
                    className="block truncate font-medium text-slate-900 hover:text-indigo-600 hover:underline"
                  >
                    {m.title}
                  </Link>
                  <p className="truncate text-xs text-slate-500">
                    {[m.authors, m.year].filter(Boolean).join(" · ") || "저자/연도 정보 없음"}
                    {m.projectName && ` · ${m.projectName}`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-xs">
                  {m.materialType && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-sm"
                        style={{ backgroundColor: TYPE_COLOR[m.materialType] }}
                      />
                      {typeLabel(m.materialType)}
                    </span>
                  )}
                  <span className="text-slate-400">{formatDate(m.createdAt)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
