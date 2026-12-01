import { cache } from "react";
import { getCurrentUser } from "@/lib/auth/dal";
import { getStorageBackend } from "@/lib/auth/mode";
import { LocalJsonStore } from "@/lib/storage/localJsonStore";
import { SupabaseStore } from "@/lib/storage/supabaseStore";
import type { DataStore } from "@/lib/storage/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type { DataStore } from "@/lib/storage/types";

let jsonStore: DataStore | undefined;
let supabaseStore: DataStore | undefined;

// 같은 요청 안에서는 Supabase 연결을 하나만 만든다(요청이 바뀌면 새로 만듦).
const requestClient = cache(createSupabaseServerClient);

/**
 * 저장소 인스턴스를 가져온다.
 * - 기본값(STORAGE_BACKEND 없음 또는 json): 로컬 JSON 파일(LocalJsonStore). 시연판도 항상 JSON.
 * - STORAGE_BACKEND=supabase + AUTH_MODE=supabase: Supabase DB(SupabaseStore, 로그인 사용자 권한 + RLS).
 */
export function getStore(): DataStore {
  if (getStorageBackend() === "supabase") {
    supabaseStore ??= new SupabaseStore(
      () => requestClient(),
      async () => (await getCurrentUser())?.id ?? null
    );
    return supabaseStore;
  }
  jsonStore ??= new LocalJsonStore();
  return jsonStore;
}
