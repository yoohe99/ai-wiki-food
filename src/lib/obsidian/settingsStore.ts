import { mkdir, readFile, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import type { ObsidianSettings } from "@/lib/obsidian/types";

const SETTINGS_DIR = path.join(process.cwd(), "data");
const SETTINGS_FILE = path.join(SETTINGS_DIR, "obsidian-settings.json");

// 사용자의 기존 옵시디언 Vault(~/Documents/Obsidian Vault)를 기본 저장 경로로 사용한다.
// 다른 환경에서 실행하더라도 깨지지 않도록 홈 디렉터리를 기준으로 계산한다.
export function getDefaultVaultPath(): string {
  return path.join(os.homedir(), "Documents", "Obsidian Vault");
}

export async function getObsidianSettings(): Promise<ObsidianSettings> {
  try {
    const raw = await readFile(SETTINGS_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<ObsidianSettings>;
    return { vaultPath: parsed.vaultPath?.trim() || getDefaultVaultPath() };
  } catch {
    return { vaultPath: getDefaultVaultPath() };
  }
}

export async function saveObsidianSettings(
  settings: ObsidianSettings
): Promise<void> {
  await mkdir(SETTINGS_DIR, { recursive: true });
  await writeFile(
    SETTINGS_FILE,
    JSON.stringify(settings, null, 2),
    "utf-8"
  );
}
