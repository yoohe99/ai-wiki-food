// 데이터 접근 계층(DAL): 현재 사용자와 권한을 서버에서 확인하는 유일한 통로.
// - 역할은 매 요청 DB(profiles)에서 읽는다. 로그인 토큰(JWT)에 적힌 역할은 믿지 않는다.
// - proxy.ts는 빠른 1차 차단일 뿐이고, 모든 Server Action·Route Handler·페이지는 여기서 다시 확인한다.
// - 로컬 모드에서는 로그인 없이 LOCAL_USER(관리자)를 돌려주므로 기존 동작이 그대로다.
import { cache } from "react";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { hasPerUserStorage, isAiQuotaReady, isSupabaseAuth } from "@/lib/auth/mode";
import { LOGIN_REQUIRED_MESSAGE } from "@/lib/auth/messages";
import {
  LOCAL_USER,
  denialFor,
  toCurrentUser,
  type CurrentUser,
  type PermissionScope,
} from "@/lib/auth/policy";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type { CurrentUser, PermissionScope } from "@/lib/auth/policy";

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  if (!isSupabaseAuth()) return LOCAL_USER;
  if (!getSupabaseEnv()) return null; // 설정이 없으면 아무도 로그인한 것으로 보지 않는다(안전한 쪽)
  try {
    const supabase = await createSupabaseServerClient();
    // getUser()는 Supabase Auth 서버에 토큰을 확인한다(쿠키 내용만 믿지 않음).
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, email, display_name")
      .eq("id", data.user.id)
      .maybeSingle();
    return toCurrentUser(data.user, profile);
  } catch {
    return null;
  }
});

/** 페이지용: 로그인하지 않았으면 로그인 화면으로. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** 페이지용: 관리자가 아니면 안내 화면으로. */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/forbidden");
  return user;
}

const permissionOptions = () => ({ perUserStorage: hasPerUserStorage(), aiQuotaReady: isAiQuotaReady() });

/** 페이지용: 개인 기능(본인 논문·AI 분석 기록). 사용자별 저장소일 때만 일반 사용자 허용. */
export async function requirePersonal(): Promise<CurrentUser> {
  const user = await requireUser();
  if (denialFor(user, "personal", permissionOptions())) redirect("/forbidden");
  return user;
}

/** 페이지용: AI 실행 화면. 사용량 관리 연결 전까지 관리자만. */
export async function requireAi(): Promise<CurrentUser> {
  const user = await requireUser();
  if (denialFor(user, "ai", permissionOptions())) redirect("/forbidden");
  return user;
}

/** Server Action용: 허용이면 null, 거부면 화면에 보여 줄 문구. */
export async function getActionDenial(scope: PermissionScope): Promise<string | null> {
  return denialFor(await getCurrentUser(), scope, permissionOptions());
}

/** Route Handler(API)용: 허용이면 null, 거부면 401(비로그인)·403(권한 없음) JSON 응답. */
export async function getApiDenial(scope: PermissionScope): Promise<NextResponse | null> {
  const user = await getCurrentUser();
  const message = denialFor(user, scope, permissionOptions());
  if (!message) return null;
  const status = message === LOGIN_REQUIRED_MESSAGE ? 401 : 403;
  return NextResponse.json(
    { connected: false, success: false, error: status === 401 ? "unauthorized" : "forbidden", message },
    { status }
  );
}
