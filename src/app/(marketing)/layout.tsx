import type { ReactNode } from "react";
import NavBar from "@/components/NavBar";
import { getViewer } from "@/lib/auth/viewer";

// 공개 홈페이지·로그인 화면 전용 레이아웃. 로그인 뒤 화면(사이드바)과는 분리해
// 예전 상단 메뉴(NavBar)를 그대로 쓴다 — 방문자에게 보여 주는 공개 화면이라
// 사이드바 체계를 적용할 대상이 아니다.
export default async function MarketingLayout({ children }: { children: ReactNode }) {
  const viewer = await getViewer();
  return (
    <div className="flex min-h-full flex-col">
      <NavBar viewer={viewer} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-8 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            <span className="font-semibold text-navy-950">AI WIKI</span> · 한중 음식문화 연구 관리 시스템
          </p>
          <p>Google 계정으로 로그인 · 이메일과 이름만 확인합니다</p>
        </div>
      </footer>
    </div>
  );
}
