// 인증·권한 판단 규칙(순수 함수). Next.js·쿠키에 의존하지 않아 단독으로 시험할 수 있다.
import {
  ADMIN_ONLY_MESSAGE,
  AI_NOT_READY_MESSAGE,
  LOGIN_REQUIRED_MESSAGE,
  PERSONAL_NOT_READY_MESSAGE,
} from "@/lib/auth/messages";

export type AppRole = "admin" | "user";

export interface CurrentUser {
  id: string;
  email: string;
  displayName: string;
  role: AppRole;
  mode: "local" | "supabase";
}

/** 로컬 모드의 사용자: 로그인 없이 지금까지처럼 모든 기능을 쓰는 관리자 한 명. */
export const LOCAL_USER: CurrentUser = {
  id: "local",
  email: "",
  displayName: "로컬 사용자",
  role: "admin",
  mode: "local",
};

/**
 * 권한 범위
 * - admin:    공용 자료·프로젝트·CSV·KCI·설정·생성 이력 등 관리자 기능
 * - personal: 본인 논문·AI 분석 기록 보기·저장·삭제. 사용자별 저장소(Supabase)일 때만 일반 사용자에게 열림.
 * - ai:       AI 실행(Gemini 호출: AI 분석 실행·AI 글쓰기). 사용자별 저장소 + 사용량 관리가 모두 준비돼야 열림.
 */
export type PermissionScope = "admin" | "personal" | "ai";

/** 허용이면 null, 거부면 사용자에게 보여 줄 문구. 관리자는 모든 범위 허용. */
export function denialFor(
  user: CurrentUser | null,
  scope: PermissionScope,
  options: { perUserStorage: boolean; aiQuotaReady?: boolean }
): string | null {
  if (!user) return LOGIN_REQUIRED_MESSAGE;
  if (user.role === "admin") return null;
  if (scope === "admin") return ADMIN_ONLY_MESSAGE;
  if (!options.perUserStorage) return PERSONAL_NOT_READY_MESSAGE;
  if (scope === "ai" && !options.aiQuotaReady) return AI_NOT_READY_MESSAGE;
  return null;
}

export function normalizeEmail(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

interface IdentityLike {
  provider?: string;
  identity_data?: Record<string, unknown> | null;
}
export interface AuthUserLike {
  id: string;
  email?: string | null;
  app_metadata?: { provider?: string; providers?: unknown } | null;
  identities?: IdentityLike[] | null;
}

/** Google 신원이 연결된 계정인지(이메일·비밀번호 등 다른 방식만으로 만든 계정은 거부). */
export function isGoogleUser(user: AuthUserLike): boolean {
  const providers = user.app_metadata?.providers;
  const fromMeta =
    user.app_metadata?.provider === "google" ||
    (Array.isArray(providers) && providers.includes("google"));
  const fromIdentity = (user.identities ?? []).some((i) => i.provider === "google");
  return fromMeta || fromIdentity;
}

/** Google 신원 정보에서 해당 이메일이 인증(email_verified)되었는지. */
export function hasVerifiedGoogleEmail(user: AuthUserLike, email: string): boolean {
  const target = normalizeEmail(email);
  if (!target) return false;
  return (user.identities ?? []).some((i) => {
    if (i.provider !== "google") return false;
    const data = i.identity_data ?? {};
    const verified = data.email_verified === true || data.email_verified === "true";
    return verified && normalizeEmail(String(data.email ?? "")) === target;
  });
}

/**
 * 서버 쪽 1차 확인: 로그인한 이메일이 INITIAL_ADMIN_EMAIL과 같고 Google에서 인증된 이메일인지.
 * 실제 관리자 지정은 DB의 claim_initial_admin()이 다시 확인한 뒤에만 이루어진다.
 */
export function shouldClaimInitialAdmin(user: AuthUserLike, initialAdminEmail: string | undefined): boolean {
  const target = normalizeEmail(initialAdminEmail);
  if (!target) return false;
  return normalizeEmail(user.email) === target && hasVerifiedGoogleEmail(user, target);
}

/** 로그인 후 돌아갈 주소: 같은 사이트 안의 경로만 허용(외부 주소로 보내는 공격 방지). */
export function safeNextPath(value: string | null | undefined): string {
  if (!value) return "/";
  let path = value;
  try {
    path = decodeURIComponent(value);
  } catch {
    return "/";
  }
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return "/";
  if (/[\r\n]/.test(path)) return "/";
  if (path === "/login" || path.startsWith("/login?") || path.startsWith("/auth/")) return "/";
  return path;
}

/** 로그인 없이 열 수 있는 경로(로그인 화면과 로그인 처리 경로). */
export function isPublicPath(pathname: string): boolean {
  // "/" = 공개 홈페이지(서비스 소개). 사용자 데이터는 로그인한 사람에게만 보여 준다.
  return pathname === "/" || pathname === "/login" || pathname === "/forbidden" || pathname.startsWith("/auth/");
}

interface ProfileRow {
  role?: unknown;
  email?: unknown;
  display_name?: unknown;
}

/** Supabase 사용자 + profiles 행 → 앱 사용자. Google 계정이 아니거나 프로필이 없으면 null. */
export function toCurrentUser(user: AuthUserLike | null, profile: ProfileRow | null): CurrentUser | null {
  if (!user || !profile) return null;
  if (!isGoogleUser(user)) return null;
  return {
    id: user.id,
    email: typeof profile.email === "string" && profile.email ? profile.email : (user.email ?? ""),
    displayName: typeof profile.display_name === "string" ? profile.display_name : "",
    role: profile.role === "admin" ? "admin" : "user",
    mode: "supabase",
  };
}
