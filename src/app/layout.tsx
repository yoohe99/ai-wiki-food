import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import NavBar from "@/components/NavBar";

export const metadata: Metadata = {
  title: "AI WIKI | 한중 음식문화 연구 관리 시스템",
  description:
    "한중 음식문화 비교연구를 위한 연구 프로젝트·자료 관리 및 AI 글쓰기 지원 시스템",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-slate-50 text-slate-800">
        <NavBar />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
          {children}
        </main>
        <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-400">
          AI WIKI · 한중 음식문화 연구 관리 시스템
        </footer>
      </body>
    </html>
  );
}
