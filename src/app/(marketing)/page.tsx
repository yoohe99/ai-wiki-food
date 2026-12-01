import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/dal";
import { isSupabaseAuth } from "@/lib/auth/mode";
import { getStore } from "@/lib/storage";
import type { ResearchMaterial } from "@/lib/types";

// 공개 홈페이지. 로그인하지 않은 방문자도 볼 수 있으므로 서비스 소개만 보여 주고,
// 라이브러리 자료(제목 등)는 로그인한 사람에게만 서버에서 읽어 보여 준다.
export const dynamic = "force-dynamic";

const FEATURES = [
  {
    no: "01",
    title: "자료 수집",
    body: "논문 서지정보를 직접 입력하거나 CSV로 한 번에 등록합니다. KCI 검색 결과를 바로 가져오고, 같은 자료는 자동으로 걸러냅니다.",
    points: ["CSV 일괄 등록", "KCI 논문 검색", "중복 자료 검사"],
  },
  {
    no: "02",
    title: "AI 분석",
    body: "등록한 자료를 AI가 요약하고 핵심 개념을 정리합니다. 분석 결과는 기록으로 남아 언제든 다시 볼 수 있습니다.",
    points: ["자료 요약", "분석 기록 보관", "프로젝트별 정리"],
  },
  {
    no: "03",
    title: "논문 작성",
    body: "장·절 단위로 논문을 쓰고, 라이브러리에 등록된 자료만 근거로 삼는 AI 초안을 받아 이어 쓸 수 있습니다.",
    points: ["장·절 편집", "근거 기반 AI 초안", "자료와 문단 연결"],
  },
  {
    no: "04",
    title: "인용 및 출력",
    body: "본문 인용과 참고문헌을 자동으로 맞춰 주고, 완성한 논문을 한글(HWPX) 파일로 내려받습니다.",
    points: ["저자-연도·번호식 인용", "참고문헌 자동 정리", "HWPX 출력"],
  },
];

const WORKFLOW = [
  { step: "1", title: "프로젝트 만들기", body: "연구 주제와 목표를 정합니다." },
  { step: "2", title: "자료 모으기", body: "논문을 라이브러리에 등록합니다." },
  { step: "3", title: "분석하기", body: "AI 요약으로 자료를 빠르게 파악합니다." },
  { step: "4", title: "쓰고 인용하기", body: "자료를 근거로 장·절을 작성합니다." },
  { step: "5", title: "내보내기", body: "HWPX 파일로 내려받아 제출합니다." },
];

const ROLES = [
  {
    name: "비회원",
    desc: "가입 없이 둘러보기",
    items: ["서비스 소개와 주요 기능 보기", "이용 방법 안내 보기"],
  },
  {
    name: "일반 회원",
    desc: "Google 계정으로 바로 가입",
    items: ["라이브러리·연구 프로젝트 열람", "나만의 논문 작성·저장", "인용 정리와 HWPX 출력"],
  },
  {
    name: "관리자",
    desc: "공용 자료 관리",
    items: ["라이브러리 자료 등록·수정·삭제", "KCI 검색·CSV 일괄 등록", "AI 분석·AI 글쓰기"],
  },
];

const LIBRARY_FIELDS = ["제목", "저자", "연도", "학술지", "DOI", "초록", "키워드", "출처"];

async function loadLibraryPreview(): Promise<{ total: number; recent: ResearchMaterial[] } | null> {
  try {
    const all = await getStore().listAllMaterials();
    const recent = [...all].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")).slice(0, 5);
    return { total: all.length, recent };
  } catch {
    return null; // 미리보기를 못 읽어도 홈페이지는 그대로 보여 준다.
  }
}

function SectionHeading({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return (
    <div className="max-w-2xl">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-navy-600">{eyebrow}</p>
      <h2 className="mt-3 text-2xl font-bold tracking-tight text-navy-950 sm:text-3xl">{title}</h2>
      {body && <p className="mt-3 text-base leading-relaxed text-slate-600">{body}</p>}
    </div>
  );
}

export default async function Home() {
  const loginMode = isSupabaseAuth();
  const user = loginMode ? await getCurrentUser() : null;
  const signedIn = !loginMode || !!user; // 로컬 모드는 항상 사용 가능
  const preview = signedIn ? await loadLibraryPreview() : null;

  const primaryCta = signedIn
    ? { href: "/dashboard", label: "대시보드로 가기" }
    : { href: "/login?mode=signup", label: "Google로 무료 시작하기" };

  return (
    <div className="-my-8 sm:-my-10">
      {/* Hero */}
      <section className="full-bleed border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-20 sm:px-6 sm:py-28">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-navy-600">
            한중 음식문화 연구 플랫폼
          </p>
          <h1 className="mt-5 max-w-3xl text-4xl font-bold leading-[1.2] tracking-tight text-navy-950 sm:text-5xl">
            흩어진 논문을 모으고,
            <br />
            근거 있는 글로 잇습니다.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-slate-600">
            AI WIKI는 자료 수집부터 AI 분석, 논문 작성, 인용·HWPX 출력까지 연구의 전 과정을 한 곳에서
            관리하는 대학원 연구 지원 서비스입니다.
          </p>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Link
              href={primaryCta.href}
              className="rounded-md bg-navy-900 px-6 py-3.5 text-center text-sm font-semibold text-white transition-colors hover:bg-navy-800"
            >
              {primaryCta.label}
            </Link>
            <Link
              href="#features"
              className="rounded-md border border-slate-300 px-6 py-3.5 text-center text-sm font-semibold text-navy-900 transition-colors hover:border-navy-300 hover:bg-navy-50"
            >
              주요 기능 보기
            </Link>
          </div>
          <dl className="mt-16 grid grid-cols-2 gap-x-6 gap-y-8 border-t border-slate-200 pt-8 sm:grid-cols-4">
            {[
              ["가입", "Google 계정 하나로"],
              ["자료 수집", "CSV · KCI 검색"],
              ["인용 방식", "저자-연도 · 번호식"],
              ["출력", "한글(HWPX) 파일"],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs font-medium text-slate-500">{k}</dt>
                <dd className="mt-1 text-sm font-semibold text-navy-950">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* 서비스 소개 */}
      <section id="about" className="full-bleed scroll-mt-20 bg-white">
        <div className="mx-auto grid max-w-5xl gap-10 px-4 py-20 sm:px-6 md:grid-cols-[1fr_1.2fr] md:gap-16">
          <SectionHeading eyebrow="서비스 소개" title="연구에 필요한 일을 한 흐름으로" />
          <div className="space-y-5 text-base leading-relaxed text-slate-600">
            <p>
              논문을 찾고, 읽고, 메모하고, 인용해 글을 쓰는 일은 보통 여러 프로그램에 흩어져 있습니다. AI WIKI는 이
              과정을 <strong className="font-semibold text-navy-950">라이브러리 · 프로젝트 · 논문</strong> 세 가지로
              묶어 한 화면에서 이어지게 합니다.
            </p>
            <p>
              AI는 라이브러리에 등록된 자료만 근거로 초안을 쓰고, 어떤 자료를 바탕으로 했는지 함께 보여 줍니다. 그래서
              출처를 확인하며 믿고 고쳐 쓸 수 있습니다.
            </p>
          </div>
        </div>
      </section>

      {/* 주요 기능 */}
      <section id="features" className="full-bleed scroll-mt-20 border-y border-slate-200 bg-navy-50">
        <div className="mx-auto max-w-5xl px-4 py-20 sm:px-6">
          <SectionHeading
            eyebrow="주요 기능"
            title="수집부터 출력까지, 네 가지 기능"
            body="각 기능은 따로 써도 되고, 순서대로 이어 쓰면 하나의 논문이 완성됩니다."
          />
          <div className="mt-12 grid gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <article key={f.no} className="flex flex-col bg-white p-7 sm:p-8">
                <span className="text-sm font-semibold text-navy-600">{f.no}</span>
                <h3 className="mt-3 text-xl font-bold text-navy-950">{f.title}</h3>
                <p className="mt-3 flex-1 text-[15px] leading-relaxed text-slate-600">{f.body}</p>
                <ul className="mt-6 flex flex-wrap gap-2">
                  {f.points.map((p) => (
                    <li key={p} className="rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700">
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 이용 흐름 */}
      <section id="workflow" className="full-bleed scroll-mt-20 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-20 sm:px-6">
          <SectionHeading eyebrow="이용 흐름" title="다섯 단계로 논문 한 편" />
          <ol className="mt-12 grid gap-8 sm:grid-cols-5 sm:gap-6">
            {WORKFLOW.map((w) => (
              <li key={w.step} className="border-t-2 border-navy-900 pt-5">
                <span className="text-xs font-semibold text-navy-600">STEP {w.step}</span>
                <h3 className="mt-2 text-base font-bold text-navy-950">{w.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{w.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 라이브러리 미리보기 */}
      <section id="library" className="full-bleed scroll-mt-20 border-y border-slate-200 bg-navy-50">
        <div className="mx-auto max-w-5xl px-4 py-20 sm:px-6">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeading
              eyebrow="라이브러리"
              title="함께 쌓아 가는 연구 자료실"
              body="한중 음식문화 관련 논문을 한곳에 모아 검색·정렬하고, 프로젝트와 논문에서 바로 인용합니다."
            />
            {preview && (
              <p className="shrink-0 text-sm text-slate-600">
                지금 <strong className="text-2xl font-bold text-navy-950">{preview.total.toLocaleString("ko-KR")}</strong>건
              </p>
            )}
          </div>

          {preview ? (
            <div className="mt-10 overflow-hidden rounded-lg border border-slate-200 bg-white">
              {preview.recent.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-slate-500">아직 등록된 자료가 없습니다.</p>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {preview.recent.map((m) => (
                    <li key={m.id} className="px-6 py-4">
                      <p className="line-clamp-1 text-[15px] font-semibold text-navy-950">{m.title || "(제목 없음)"}</p>
                      <p className="mt-1 line-clamp-1 text-sm text-slate-500">
                        {[m.authors, m.year, m.journalName || m.source].filter(Boolean).join(" · ") || "서지정보 없음"}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              <div className="border-t border-slate-200 bg-white px-6 py-4 text-right">
                <Link href="/library" className="text-sm font-semibold text-navy-700 hover:text-navy-950">
                  라이브러리 전체 보기 →
                </Link>
              </div>
            </div>
          ) : (
            <div className="mt-10 rounded-lg border border-slate-200 bg-white p-7 sm:p-8">
              <p className="text-sm font-semibold text-navy-950">자료마다 이런 정보를 정리합니다</p>
              <ul className="mt-4 flex flex-wrap gap-2">
                {LIBRARY_FIELDS.map((f) => (
                  <li key={f} className="rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700">
                    {f}
                  </li>
                ))}
              </ul>
              <div className="mt-8 flex flex-col gap-3 border-t border-slate-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-600">등록된 자료 목록은 로그인한 회원에게만 보입니다.</p>
                <Link
                  href="/login?next=/library"
                  className="rounded-md bg-navy-900 px-5 py-2.5 text-center text-sm font-semibold text-white hover:bg-navy-800"
                >
                  로그인하고 라이브러리 보기
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 이용 안내 */}
      <section id="guide" className="full-bleed scroll-mt-20 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-20 sm:px-6">
          <SectionHeading
            eyebrow="이용 안내"
            title="누구나 가입하고 바로 시작합니다"
            body="별도 승인 없이 Google 계정으로 가입하면 일반 회원이 됩니다. 이메일과 이름만 확인하며, Google Drive 권한은 요청하지 않습니다."
          />
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {ROLES.map((r) => (
              <div key={r.name} className="rounded-lg border border-slate-200 p-6">
                <h3 className="text-lg font-bold text-navy-950">{r.name}</h3>
                <p className="mt-1 text-sm text-slate-500">{r.desc}</p>
                <ul className="mt-5 space-y-2.5 border-t border-slate-200 pt-5">
                  {r.items.map((i) => (
                    <li key={i} className="flex gap-2 text-sm text-slate-700">
                      <span aria-hidden className="mt-[0.55em] h-1 w-1 shrink-0 rounded-full bg-navy-600" />
                      {i}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 마지막 안내 */}
      <section className="full-bleed bg-navy-950">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-16 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h2 className="text-2xl font-bold text-white">지금 바로 연구를 정리해 보세요</h2>
            <p className="mt-2 text-sm text-navy-200">가입은 1분이면 충분합니다.</p>
          </div>
          <Link
            href={primaryCta.href}
            className="rounded-md bg-white px-6 py-3.5 text-center text-sm font-semibold text-navy-950 hover:bg-navy-100"
          >
            {primaryCta.label}
          </Link>
        </div>
      </section>
    </div>
  );
}
