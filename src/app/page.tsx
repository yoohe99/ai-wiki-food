import Link from "next/link";

interface FlowStep {
  step: string;
  title: string;
  description: string;
  status?: string;
  href?: string;
}

const FLOW_STEPS: FlowStep[] = [
  {
    step: "1",
    title: "프로젝트 생성",
    description: "프로젝트명과 연구 주제를 입력해 새 연구 프로젝트를 만듭니다.",
    href: "/projects/new",
  },
  {
    step: "2",
    title: "자료 수집",
    description:
      "논문 제목·저자·발행 연도·키워드·초록 등 참고 자료를 프로젝트별로 등록합니다.",
    href: "/projects",
  },
  {
    step: "3",
    title: "연구 메모 작성",
    description:
      "자료를 등록하면서 떠오른 생각과 분석 내용을 함께 메모로 남깁니다.",
    href: "/projects",
  },
  {
    step: "4",
    title: "AI 글쓰기",
    description: "연구 주제와 핵심 내용을 입력하면 AI가 초안을 작성합니다.",
    status: "API 키 설정 필요",
    href: "/write",
  },
  {
    step: "5",
    title: "결과 저장",
    description:
      "완성한 글을 옵시디언·Google Drive 폴더에 저장하는 기능을 준비 중입니다. 지금은 프로젝트 정보와 자료를 각 서비스로 내보낼 수 있습니다.",
    status: "준비 중",
  },
];

export default function Home() {
  return (
    <div className="flex flex-col gap-12">
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm sm:py-16">
        <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">
          AI WIKI
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          한중 음식문화 연구 관리 시스템
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
          연구 프로젝트 생성부터 자료 수집, 연구 메모, AI 글쓰기까지 — 한중
          음식문화 비교연구의 전 과정을 한 곳에서 관리하는 대학원 연구 지원
          웹앱입니다.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/projects/new"
            className="w-full rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 sm:w-auto"
          >
            새 연구 프로젝트 만들기
          </Link>
          <Link
            href="/write"
            className="w-full rounded-lg border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 sm:w-auto"
          >
            AI 글쓰기 열기
          </Link>
        </div>
        <Link
          href="/projects"
          className="mt-4 inline-block text-sm text-indigo-600 hover:underline"
        >
          기존 프로젝트 목록 보기 →
        </Link>
      </section>

      <section>
        <h2 className="text-xl font-semibold text-slate-900">
          이렇게 진행됩니다
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          AI WIKI에서의 연구 작업은 아래 5단계 흐름으로 이어집니다.
        </p>

        <ol className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {FLOW_STEPS.map((item) => {
            const content = (
              <>
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-semibold text-white">
                    {item.step}
                  </span>
                  <p className="text-sm font-semibold text-slate-900">
                    {item.title}
                  </p>
                </div>
                <p className="mt-2 flex-1 text-xs leading-relaxed text-slate-600">
                  {item.description}
                </p>
                {item.status && (
                  <span className="mt-3 inline-flex w-fit items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                    {item.status}
                  </span>
                )}
              </>
            );

            const baseClassName =
              "flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm";

            return (
              <li key={item.step}>
                {item.href ? (
                  <Link
                    href={item.href}
                    className={`${baseClassName} h-full transition-shadow hover:shadow-md`}
                  >
                    {content}
                  </Link>
                ) : (
                  <div className={`${baseClassName} h-full`}>{content}</div>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
