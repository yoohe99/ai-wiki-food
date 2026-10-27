import { mkdir, readFile, rm, writeFile } from "fs/promises";
import path from "path";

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

export async function getStoredTokens(): Promise<StoredGoogleTokens | null> {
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
export async function saveTokens(
  tokens: StoredGoogleTokens
): Promise<void> {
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
  try {
    await rm(TOKENS_FILE);
  } catch {
    // 이미 없으면 무시
  }
}
