"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  AnalysisIcon,
  CloseIcon,
  DashboardIcon,
  HistoryIcon,
  LibraryIcon,
  MenuIcon,
  ProjectsIcon,
  SearchIcon,
  SettingsIcon,
  TimelineIcon,
  TransferIcon,
  WriteIcon,
} from "@/components/icons";
import type { Viewer } from "@/lib/auth/viewer";

interface NavItem {
  href: string;
  label: string;
  icon: (props: { className?: string }) => ReactNode;
  adminOnly?: boolean;
  loginOnly?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

// 메뉴 구조·접근 권한(adminOnly·loginOnly)은 예전 NavBar와 동일하게 유지하고,
// 성격이 비슷한 메뉴끼리 3개 그룹으로만 묶었다. 경로는 하나도 바뀌지 않았다.
const NAV_GROUPS: NavGroup[] = [
  {
    title: "연구 관리",
    items: [
      { href: "/dashboard", label: "대시보드", icon: DashboardIcon },
      { href: "/projects", label: "연구 프로젝트", icon: ProjectsIcon },
      { href: "/library", label: "라이브러리", icon: LibraryIcon },
      { href: "/timeline", label: "타임라인", icon: TimelineIcon },
    ],
  },
  {
    title: "AI 도구",
    items: [
      { href: "/kci", label: "KCI 검색", icon: SearchIcon, adminOnly: true },
      { href: "/analysis", label: "AI 분석", icon: AnalysisIcon, adminOnly: true },
      { href: "/write", label: "AI 글쓰기", icon: WriteIcon, adminOnly: true },
    ],
  },
  {
    title: "관리",
    items: [
      { href: "/history", label: "생성 이력", icon: HistoryIcon, adminOnly: true },
      { href: "/settings/obsidian", label: "옵시디언 설정", icon: SettingsIcon, adminOnly: true },
      { href: "/settings/google-drive", label: "Google Drive 설정", icon: SettingsIcon, adminOnly: true },
      { href: "/admin/migrate", label: "데이터 이전", icon: TransferIcon, adminOnly: true, loginOnly: true },
    ],
  },
];

function visibleGroups(viewer: Viewer): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => (viewer.isAdmin || !item.adminOnly) && (viewer.loginMode || !item.loginOnly)
    ),
  })).filter((group) => group.items.length > 0);
}

function NavLink({ item, active, onNavigate }: { item: NavItem; active: boolean; onNavigate: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        active ? "bg-navy-50 text-navy-900" : "text-slate-600 hover:bg-navy-50/60 hover:text-navy-900"
      }`}
    >
      <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-navy-900" : "text-slate-400"}`} />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

export default function AppShell({ viewer, children }: { viewer: Viewer; children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const groups = visibleGroups(viewer);
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  // 키보드 사용자를 위해 Esc로 모바일 메뉴를 닫을 수 있게 한다.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const navList = (onNavigate: () => void) => (
    <nav className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.title} className="flex flex-col gap-1">
          <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">
            {group.title}
          </p>
          {group.items.map((item) => (
            <NavLink key={item.href} item={item} active={isActive(item.href)} onNavigate={onNavigate} />
          ))}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-full flex-col">
      {/* 헤더와 사이드바 둘 다 h-14로 높이를 맞췄다. */}
      <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="메뉴 열기"
          aria-expanded={open}
          className="flex h-9 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-navy-50 lg:hidden"
        >
          <MenuIcon className="h-6 w-6" />
        </button>
        <Link href="/dashboard" className="flex shrink-0 items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-navy-900 text-xs font-bold text-white">
            AW
          </span>
          <span className="hidden text-base font-bold tracking-tight text-navy-950 sm:inline">AI WIKI</span>
        </Link>

        <div className="ml-auto flex items-center gap-3">
          {viewer.loginMode && viewer.signedIn && (
            <>
              <span
                className={`hidden rounded-full px-2 py-0.5 text-xs font-semibold sm:inline ${
                  viewer.isAdmin ? "bg-navy-100 text-navy-900" : "bg-slate-100 text-slate-700"
                }`}
              >
                {viewer.isAdmin ? "관리자" : "사용자"}
              </span>
              <span className="hidden max-w-48 truncate text-xs text-slate-500 md:inline" title={viewer.email}>
                {viewer.email}
              </span>
              <form action="/auth/signout" method="post">
                <button
                  type="submit"
                  className="rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-navy-50 hover:text-navy-900"
                >
                  로그아웃
                </button>
              </form>
            </>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-slate-200 bg-white px-3 py-5 lg:block">
          {navList(() => {})}
        </aside>

        {open && (
          <div className="fixed inset-0 z-30 lg:hidden">
            <button
              type="button"
              aria-label="메뉴 닫기"
              onClick={() => setOpen(false)}
              className="absolute inset-0 bg-navy-950/40"
            />
            <div className="absolute inset-y-0 left-0 flex w-72 max-w-[80vw] flex-col gap-5 overflow-y-auto bg-white px-4 py-5 shadow-xl">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-navy-950">메뉴</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="메뉴 닫기"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-navy-50"
                >
                  <CloseIcon className="h-5 w-5" />
                </button>
              </div>
              {navList(() => setOpen(false))}
            </div>
          </div>
        )}

        <main className="min-w-0 flex-1 overflow-x-hidden">
          <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
