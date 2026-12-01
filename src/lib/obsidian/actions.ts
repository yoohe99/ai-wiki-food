"use server";

import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getActionDenial } from "@/lib/auth/dal";

import { revalidatePath } from "next/cache";
import { getStore } from "@/lib/storage";
import { exportProjectToObsidian } from "@/lib/obsidian/exporter";
import {
  getObsidianSettings,
  saveObsidianSettings,
} from "@/lib/obsidian/settingsStore";
import type { ObsidianExportResult } from "@/lib/obsidian/types";
import { checkVaultPath } from "@/lib/obsidian/validate";

export interface SettingsActionState {
  status: "idle" | "success" | "error";
  message: string;
  vaultPath: string;
}

export async function saveObsidianSettingsAction(
  prevState: SettingsActionState,
  formData: FormData
): Promise<SettingsActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE, vaultPath: String(formData.get("vaultPath") ?? "") };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied, vaultPath: String(formData.get("vaultPath") ?? "") };
  const vaultPath = String(formData.get("vaultPath") ?? "").trim();

  if (!vaultPath) {
    return {
      status: "error",
      message: "저장 경로를 입력하세요.",
      vaultPath: prevState.vaultPath,
    };
  }

  const check = await checkVaultPath(vaultPath);
  if (!check.ok) {
    return { status: "error", message: check.message, vaultPath };
  }

  await saveObsidianSettings({ vaultPath });
  revalidatePath("/settings/obsidian");
  revalidatePath("/projects");

  return {
    status: "success",
    message: "옵시디언 저장 경로가 저장되었습니다.",
    vaultPath,
  };
}

export interface ExportActionState {
  status: "idle" | "success" | "partial" | "error";
  message: string;
  result?: ObsidianExportResult;
}

// prevState/formData는 useActionState 액션 시그니처를 맞추기 위해 필요하지만
// 내보내기 동작 자체는 projectId만으로 수행되므로 사용하지 않는다.
export async function exportProjectToObsidianAction(
  projectId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  prevState: ExportActionState,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  formData: FormData
): Promise<ExportActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied };
  const [settings, project] = await Promise.all([
    getObsidianSettings(),
    getStore().getProject(projectId),
  ]);

  if (!project) {
    return { status: "error", message: "프로젝트를 찾을 수 없습니다." };
  }

  const materials = await getStore().listMaterials(projectId);
  const result = await exportProjectToObsidian(
    settings.vaultPath,
    project,
    materials
  );

  if (!result.success) {
    return { status: "error", message: result.message, result };
  }

  const hasSkipped = result.files.some((f) => f.status === "skipped");

  return {
    status: hasSkipped ? "partial" : "success",
    message: result.message,
    result,
  };
}
