import type { ReactNode } from "react";
import AppShell from "@/components/AppShell";
import { getViewer } from "@/lib/auth/viewer";

// 로그인 뒤 쓰는 모든 화면(대시보드·프로젝트·라이브러리 등)의 공통 레이아웃.
// 로그인 여부·권한 확인은 각 페이지가 requireUser 등으로 이미 하고 있으므로
// 여기서는 화면 표시용 뷰어 정보만 읽는다.
export default async function AppGroupLayout({ children }: { children: ReactNode }) {
  const viewer = await getViewer();
  return <AppShell viewer={viewer}>{children}</AppShell>;
}
