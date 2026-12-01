import { mkdir, readFile, writeFile } from "fs/promises";
import { assertWritable, isReadOnlyDemo } from "@/lib/demoMode";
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
  // 시연판에서는 Obsidian을 쓰지 않는다. 서버 컴퓨터의 홈 폴더 경로가 화면에 보이지 않도록 안내 문구만 돌려준다.
  if (isReadOnlyDemo()) return { vaultPath: "(읽기 전용 시연판에서는 사용하지 않음)" };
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
  assertWritable();
  await mkdir(SETTINGS_DIR, { recursive: true });
  await writeFile(
    SETTINGS_FILE,
    JSON.stringify(settings, null, 2),
    "utf-8"
  );
}
