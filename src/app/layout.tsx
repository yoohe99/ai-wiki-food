import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";

export const metadata: Metadata = {
  title: "AI WIKI | 한중 음식문화 연구 관리 시스템",
  description:
    "한중 음식문화 비교연구를 위한 연구 프로젝트·자료 관리 및 AI 글쓰기 지원 시스템",
  // 읽기 전용 시연판(공개 링크)은 검색엔진에 노출되지 않게 한다.
  ...(isReadOnlyDemo() ? { robots: { index: false, follow: false } } : {}),
};

// 화면 틀(상단 메뉴·사이드바)은 (marketing)/(app) 라우트 그룹의 layout이 각자 맡는다.
// 여기서는 모든 화면이 공통으로 쓰는 html/body와 읽기 전용 시연판 배너만 둔다.
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" className="h-full antialiased">
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/static/pretendard.css"
        />
      </head>
      <body className="flex min-h-full flex-col bg-[var(--background)] text-[var(--foreground)]">
        {isReadOnlyDemo() && (
          <div
            role="status"
            className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900"
          >
            {READ_ONLY_MESSAGE}
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </body>
    </html>
  );
}
