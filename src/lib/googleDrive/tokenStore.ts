import { mkdir, readFile, rm, writeFile } from "fs/promises";
import { assertWritable, isReadOnlyDemo } from "@/lib/demoMode";
import path from "path";
import { getCurrentUser } from "@/lib/auth/dal";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isPerUserDriveMode, isPerUserDriveReady } from "@/lib/googleDrive/env";
import { decryptForUser, encryptForUser, getTokenKey } from "@/lib/googleDrive/tokenCrypto";

// Google Drive 토큰 저장소.
// - 로컬 모드(로그인 없음, 사용자 1명): 지금처럼 data/google-tokens.json 파일 1개.
// - 로그인 모드: 사용자별로 Supabase drive_connections 표에 암호화해 저장한다(공용 파일은 읽지도 쓰지도 않음).
//   항상 "현재 로그인한 사용자 본인"의 행만 다룬다. 다른 사용자 id를 받는 함수는 없다.

const TOKENS_DIR = path.join(process.cwd(), "data");
const TOKENS_FILE = path.join(TOKENS_DIR, "google-tokens.json");

// googleapis의 Credentials 타입과 호환되는 최소 형태만 정의한다.
export interface StoredGoogleTokens {
  access_token?: string | null;
  refresh_token?: string | null;
  scope?: string;
  token_type?: string | null;
  expiry_date?: number | null;
}

function pickTokens(t: StoredGoogleTokens): StoredGoogleTokens {
  return {
    access_token: t.access_token ?? null,
    refresh_token: t.refresh_token ?? null,
    scope: t.scope,
    token_type: t.token_type ?? null,
    expiry_date: t.expiry_date ?? null,
  };
}

// ── 사용자별(로그인 모드) ───────────────────────────────────
async function userContext() {
  if (!isPerUserDriveReady()) return null;
  const user = await getCurrentUser();
  const key = getTokenKey();
  if (!user || !key) return null;
  return { userId: user.id, key, client: await createSupabaseServerClient() };
}

async function getUserTokens(): Promise<StoredGoogleTokens | null> {
  const ctx = await userContext();
  if (!ctx) return null;
  const { data, error } = await ctx.client
    .from("drive_connections")
    .select("token_ciphertext")
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (error || !data) return null;
  const plain = decryptForUser(data.token_ciphertext as string, ctx.userId, ctx.key);
  if (!plain) return null;
  try {
    return JSON.parse(plain) as StoredGoogleTokens;
  } catch {
    return null;
  }
}

async function saveUserTokens(tokens: StoredGoogleTokens, googleEmail?: string): Promise<void> {
  const ctx = await userContext();
  if (!ctx) throw new Error("로그인 상태 또는 Drive 저장 설정을 확인할 수 없습니다.");
  const existing = (await getUserTokens()) ?? {};
  const merged = pickTokens({
    ...existing,
    ...tokens,
    refresh_token: tokens.refresh_token ?? existing.refresh_token,
  });
  const row: Record<string, unknown> = {
    user_id: ctx.userId,
    token_ciphertext: encryptForUser(JSON.stringify(merged), ctx.userId, ctx.key),
    scopes: merged.scope ?? "",
  };
  if (googleEmail !== undefined) row.google_email = googleEmail.slice(0, 320);
  const { error } = await ctx.client.from("drive_connections").upsert(row, { onConflict: "user_id" });
  if (error) throw new Error("Drive 연결 정보를 저장하지 못했습니다.");
}

async function clearUserTokens(): Promise<void> {
  const ctx = await userContext();
  if (!ctx) return;
  await ctx.client.from("drive_connections").delete().eq("user_id", ctx.userId);
}

/** 로그인 모드: 저장된 Google 계정 이메일(화면 표시용). */
export async function getConnectedGoogleEmail(): Promise<string | null> {
  const ctx = await userContext();
  if (!ctx) return null;
  const { data } = await ctx.client
    .from("drive_connections")
    .select("google_email")
    .eq("user_id", ctx.userId)
    .maybeSingle();
  return (data?.google_email as string | undefined) || null;
}

// ── 공통 진입점 ─────────────────────────────────────────────
export async function getStoredTokens(): Promise<StoredGoogleTokens | null> {
  if (isReadOnlyDemo()) return null; // 시연판에서는 Google 토큰을 읽지 않는다
  if (isPerUserDriveMode()) return getUserTokens();
  try {
    const raw = await readFile(TOKENS_FILE, "utf-8");
    return JSON.parse(raw) as StoredGoogleTokens;
  } catch {
    return null;
  }
}

/**
 * 토큰을 저장한다. refresh_token은 최초 인증 시 한 번만 내려오는 경우가 많으므로,
 * 새 토큰에 refresh_token이 없으면 기존에 저장된 값을 유지한다.
 */
export async function saveTokens(tokens: StoredGoogleTokens, googleEmail?: string): Promise<void> {
  assertWritable();
  if (isPerUserDriveMode()) return saveUserTokens(tokens, googleEmail);
  const existing = (await getStoredTokens()) ?? {};
  const merged: StoredGoogleTokens = {
    ...existing,
    ...tokens,
    refresh_token: tokens.refresh_token ?? existing.refresh_token,
  };

  await mkdir(TOKENS_DIR, { recursive: true });
  await writeFile(TOKENS_FILE, JSON.stringify(merged, null, 2), "utf-8");
}

export async function clearTokens(): Promise<void> {
  assertWritable();
  if (isPerUserDriveMode()) return clearUserTokens();
  try {
    await rm(TOKENS_FILE);
  } catch {
    // 이미 없으면 무시
  }
}
