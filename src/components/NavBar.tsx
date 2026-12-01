"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

// adminOnly: 로그인 모드에서 관리자에게만 보이는 메뉴(메뉴 숨김은 편의일 뿐, 실제 차단은 서버가 한다).
// 논문·AI 메뉴는 개인 저장 공간과 AI 사용량 관리가 연결되기 전까지 관리자 전용이다.
const NAV_ITEMS = [
  { href: "/", label: "홈", adminOnly: false, loginOnly: false },
  { href: "/dashboard", label: "대시보드", adminOnly: false },
  { href: "/projects", label: "연구 프로젝트", adminOnly: false },
  { href: "/library", label: "라이브러리", adminOnly: false },
  { href: "/kci", label: "KCI 검색", adminOnly: true },
  { href: "/timeline", label: "타임라인", adminOnly: false },
  { href: "/analysis", label: "AI 분석", adminOnly: true },
  { href: "/write", label: "AI 글쓰기", adminOnly: true },
  { href: "/history", label: "생성 이력", adminOnly: true },
  { href: "/settings/obsidian", label: "옵시디언 설정", adminOnly: true },
  { href: "/settings/google-drive", label: "Google Drive 설정", adminOnly: true },
  { href: "/admin/migrate", label: "데이터 이전", adminOnly: true, loginOnly: true },
];

// 로그인 전(로그인 모드) 방문자에게 보이는 공개 메뉴. 모두 홈페이지 안의 구역으로 이동한다.
const PUBLIC_ITEMS = [
  { href: "/#about", label: "서비스 소개" },
  { href: "/#features", label: "주요 기능" },
  { href: "/#library", label: "라이브러리" },
  { href: "/#guide", label: "이용 안내" },
];

export interface NavViewer {
  loginMode: boolean;
  signedIn: boolean;
  email: string;
  isAdmin: boolean;
}

export default function NavBar({ viewer }: { viewer: NavViewer }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // 로그인 모드에서 로그인 전에는 메뉴를 보이지 않는다. 로컬 모드는 지금처럼 모든 메뉴.
  // loginOnly: 로그인 모드에서만 의미 있는 메뉴(데이터 이전).
  const isPublic = viewer.loginMode && !viewer.signedIn;
  const items = isPublic
    ? PUBLIC_ITEMS
    : NAV_ITEMS.filter((item) => (viewer.isAdmin || !item.adminOnly) && (viewer.loginMode || !item.loginOnly));

  const isActive = (href: string) =>
    href.startsWith("/#") ? false : href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-navy-900 text-sm font-bold text-white">
            AW
          </span>
          <span className="text-lg font-bold tracking-tight text-navy-950">
            AI WIKI
          </span>
        </Link>

        {/* 메뉴가 많아 1024px 화면에서도 한 줄에 들어가도록 간격을 조금 줄였다. */}
        <nav className="hidden items-center gap-0.5 lg:flex">
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`whitespace-nowrap rounded-md px-2 py-2 text-sm font-medium transition-colors ${
                isActive(item.href)
                  ? "bg-navy-50 text-navy-900"
                  : "text-slate-600 hover:bg-slate-100 hover:text-navy-950"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {isPublic && (
          <div className="hidden shrink-0 items-center gap-1 lg:flex">
            <Link href="/login" className="rounded-md px-3 py-2 text-sm font-medium text-slate-700 hover:text-navy-950">
              로그인
            </Link>
            <Link
              href="/login?mode=signup"
              className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800"
            >
              회원가입
            </Link>
          </div>
        )}

        {viewer.loginMode && viewer.signedIn && (
          <div className="hidden shrink-0 items-center gap-2 lg:flex">
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                viewer.isAdmin ? "bg-navy-100 text-navy-900" : "bg-slate-100 text-slate-700"
              }`}
            >
              {viewer.isAdmin ? "관리자" : "사용자"}
            </span>
            <span className="max-w-40 truncate text-xs text-slate-500" title={viewer.email}>
              {viewer.email}
            </span>
            <form action="/auth/signout" method="post">
              <button type="submit" className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100">
                로그아웃
              </button>
            </form>
          </div>
        )}

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="메뉴 열기"
          aria-expanded={open}
          className="flex h-9 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 lg:hidden"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.8}
            stroke="currentColor"
            className="h-6 w-6"
          >
            {open ? (
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5M3.75 17.25h16.5" />
            )}
          </svg>
        </button>
      </div>

      {open && (
        <nav className="flex flex-col gap-1 border-t border-slate-200 bg-white px-4 py-3 lg:hidden">
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className={`rounded-md px-3 py-2 text-sm font-medium ${
                isActive(item.href)
                  ? "bg-navy-50 text-navy-900"
                  : "text-slate-600 hover:bg-slate-100 hover:text-navy-950"
              }`}
            >
              {item.label}
            </Link>
          ))}
          {isPublic && (
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-slate-200 pt-3">
              <Link
                href="/login"
                onClick={() => setOpen(false)}
                className="rounded-md border border-slate-300 px-3 py-2 text-center text-sm font-medium text-navy-950"
              >
                로그인
              </Link>
              <Link
                href="/login?mode=signup"
                onClick={() => setOpen(false)}
                className="rounded-md bg-navy-900 px-3 py-2 text-center text-sm font-semibold text-white"
              >
                회원가입
              </Link>
            </div>
          )}
          {viewer.loginMode && viewer.signedIn && (
            <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-3 text-xs text-slate-600">
              <span className="truncate">
                {viewer.isAdmin ? "관리자" : "사용자"} · {viewer.email}
              </span>
              <form action="/auth/signout" method="post">
                <button type="submit" className="rounded-md px-2 py-1 font-medium hover:bg-slate-100">
                  로그아웃
                </button>
              </form>
            </div>
          )}
        </nav>
      )}
    </header>
  );
}
