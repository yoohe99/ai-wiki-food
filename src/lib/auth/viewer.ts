// 레이아웃(마케팅·앱) 양쪽에서 똑같이 쓰는 "현재 접속자" 정보.
// 기존 src/app/layout.tsx에 있던 로직을 그대로 옮긴 것으로, 인증 방식 자체는 바꾸지 않는다.
import { getCurrentUser } from "@/lib/auth/dal";
import { isSupabaseAuth } from "@/lib/auth/mode";

export interface Viewer {
  loginMode: boolean;
  signedIn: boolean;
  email: string;
  isAdmin: boolean;
}

export async function getViewer(): Promise<Viewer> {
  const loginMode = isSupabaseAuth();
  const user = loginMode ? await getCurrentUser() : null;
  return loginMode
    ? { loginMode: true, signedIn: !!user, email: user?.email ?? "", isAdmin: user?.role === "admin" }
    : { loginMode: false, signedIn: true, email: "", isAdmin: true };
}
