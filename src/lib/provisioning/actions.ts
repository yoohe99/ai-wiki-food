"use server";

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
