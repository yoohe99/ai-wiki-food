import { access, constants, stat } from "fs/promises";
import { isAbsolute } from "path";
import type { ObsidianPathCheckResult } from "@/lib/obsidian/types";

/**
 * 지정한 경로가 실제로 존재하는 폴더이고, 쓰기 권한이 있는지 확인한다.
 * 실패 시 사용자가 바로 원인을 알 수 있도록 구체적인 메시지를 반환한다.
 */
export async function checkVaultPath(
  vaultPath: string
): Promise<ObsidianPathCheckResult> {
  const trimmed = vaultPath.trim();

  if (!trimmed) {
    return { ok: false, message: "저장 경로를 입력하세요." };
  }

  if (!isAbsolute(trimmed)) {
    return {
      ok: false,
      message: "절대 경로를 입력하세요. 예) /Users/사용자명/Documents/Obsidian Vault",
    };
  }

  let isDirectory = false;
  try {
    const stats = await stat(trimmed);
    isDirectory = stats.isDirectory();
  } catch {
    return {
      ok: false,
      message: `경로를 찾을 수 없습니다: "${trimmed}". 폴더가 실제로 존재하는지 확인하세요.`,
    };
  }

  if (!isDirectory) {
    return {
      ok: false,
      message: `"${trimmed}"는 폴더가 아닙니다. 옵시디언 Vault 폴더 경로를 입력하세요.`,
    };
  }

  try {
    await access(trimmed, constants.W_OK);
  } catch {
    return {
      ok: false,
      message: `"${trimmed}" 경로에 쓰기 권한이 없습니다. 폴더 권한을 확인하세요.`,
    };
  }

  return { ok: true, message: "경로를 확인했습니다. 이 폴더에 저장할 수 있습니다." };
}
