// 로그인 모드 스위치.
// - AUTH_MODE=supabase 일 때만 Google 로그인(Supabase Auth)을 사용한다.
// - 값이 없거나 다른 값이면 "local": 지금까지처럼 로그인 없이 로컬 사용자 한 명(관리자)으로 동작한다.
// - 읽기 전용 시연판(demoMode)은 이 스위치와 별개로 동작한다.
import { isReadOnlyDemo } from "@/lib/demoMode";

export type AuthMode = "local" | "supabase";

export function getAuthMode(): AuthMode {
  return process.env.AUTH_MODE === "supabase" ? "supabase" : "local";
}

export function isSupabaseAuth(): boolean {
  return getAuthMode() === "supabase";
}

/**
 * 일반 사용자에게 개인 기능(본인 논문·AI 분석 기록 관리)을 열어도 되는지.
 * 사용자별 저장소(Supabase DB)를 쓸 때만 true. 로컬 JSON은 모든 사용자가 한 파일을 함께 쓰므로 false
 * (그동안 로그인 모드의 개인 기능은 관리자만).
 */
export function hasPerUserStorage(): boolean {
  return getStorageBackend() === "supabase";
}

/**
 * 일반 사용자에게 AI 실행(Gemini 호출)을 열어도 되는지.
 * Gemini 사용량 예약·정산(reserve_ai_call / settle_ai_call) 연결 전까지는 false(관리자만).
 */
export function isAiQuotaReady(): boolean {
  return false;
}

export type StorageBackend = "json" | "supabase";

/**
 * 저장소 선택. 기본값은 json(현재와 같음).
 * - STORAGE_BACKEND=supabase 이고 로그인 모드(AUTH_MODE=supabase)일 때만 Supabase DB를 쓴다.
 *   Supabase 저장소는 로그인 사용자 세션으로만 동작하므로 로그인 모드가 아니면 쓸 수 없다.
 * - 읽기 전용 시연판은 항상 json(demo-data/db.json).
 */
export function getStorageBackend(): StorageBackend {
  if (isReadOnlyDemo()) return "json";
  return process.env.STORAGE_BACKEND === "supabase" && isSupabaseAuth() ? "supabase" : "json";
}

