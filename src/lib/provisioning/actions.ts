"use server";

import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getActionDenial } from "@/lib/auth/dal";

import { revalidatePath } from "next/cache";
import { getStore } from "@/lib/storage";
import { retryProjectProvisioning } from "@/lib/provisioning/service";
import type { ProvisioningLogEntry, ProvisioningProvider } from "@/lib/types";

export interface RetryProvisioningActionState {
  status: "idle" | "success" | "failed" | "skipped" | "error";
  message: string;
  entry?: ProvisioningLogEntry;
}

export async function retryProvisioningAction(
  projectId: string,
  provider: ProvisioningProvider,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  prevState: RetryProvisioningActionState,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  formData: FormData
): Promise<RetryProvisioningActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied };
  const project = await getStore().getProject(projectId);
  if (!project) {
    return { status: "error", message: "프로젝트를 찾을 수 없습니다." };
  }

  const entry = await retryProjectProvisioning(project, provider);
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/history");

  return {
    status: entry.status,
    message: entry.message,
    entry,
  };
}
