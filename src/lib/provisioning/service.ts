import { getStore } from "@/lib/storage";
import { ensureObsidianProjectFolderStructure } from "@/lib/obsidian/exporter";
import { getObsidianSettings } from "@/lib/obsidian/settingsStore";
import { getDriveClient } from "@/lib/googleDrive/driveClient";
import {
  ensureAiDraftsFolder,
  ensureProjectFolder,
  ensureRootFolder,
} from "@/lib/googleDrive/driveFs";
import { sanitizeFolderName } from "@/lib/obsidian/paths";
import type {
  NewProvisioningLogEntryInput,
  ProvisioningLogEntry,
  ProvisioningProvider,
  ResearchProject,
} from "@/lib/types";

/**
 * 옵시디언에 프로젝트 폴더 + "AI 초안" 하위 폴더를 준비한다.
 * 이 함수는 절대 throw하지 않는다 — 모든 실패는 로그 항목으로 변환해 반환한다.
 */
async function provisionObsidianFolder(
  project: ResearchProject
): Promise<NewProvisioningLogEntryInput> {
  const base = {
    projectId: project.id,
    projectName: project.name,
    provider: "obsidian" as ProvisioningProvider,
    attemptedAt: new Date().toISOString(),
  };

  try {
    const settings = await getObsidianSettings();
    if (!settings.vaultPath.trim()) {
      return {
        ...base,
        status: "skipped",
        message:
          "옵시디언 저장 경로가 설정되어 있지 않아 건너뛰었습니다. 설정 화면에서 경로를 지정한 뒤 다시 시도하세요.",
      };
    }

    const folderPath = await ensureObsidianProjectFolderStructure(
      settings.vaultPath,
      project
    );

    return {
      ...base,
      status: "success",
      location: folderPath,
      message: "옵시디언 프로젝트 폴더와 AI 초안 폴더를 생성(확인)했습니다.",
    };
  } catch (err) {
    return {
      ...base,
      status: "failed",
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Google Drive에 프로젝트 폴더 + "AI 초안" 하위 폴더를 준비한다.
 * 이 함수도 절대 throw하지 않는다.
 */
async function provisionGoogleDriveFolder(
  project: ResearchProject
): Promise<NewProvisioningLogEntryInput> {
  const base = {
    projectId: project.id,
    projectName: project.name,
    provider: "google-drive" as ProvisioningProvider,
    attemptedAt: new Date().toISOString(),
  };

  try {
    const drive = await getDriveClient();
    if (!drive) {
      return {
        ...base,
        status: "skipped",
        message:
          "Google Drive에 연결되어 있지 않아 건너뛰었습니다. 설정 화면에서 연결한 뒤 다시 시도하세요.",
      };
    }

    const rootFolderId = await ensureRootFolder(drive);
    const projectFolderId = await ensureProjectFolder(
      drive,
      rootFolderId,
      project.name
    );
    await ensureAiDraftsFolder(drive, projectFolderId);

    return {
      ...base,
      status: "success",
      location: `Drive: AI-WIKI/${sanitizeFolderName(project.name)}`,
      message: "Google Drive 프로젝트 폴더와 AI 초안 폴더를 생성(확인)했습니다.",
    };
  } catch (err) {
    return {
      ...base,
      status: "failed",
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

function provisionFolder(
  project: ResearchProject,
  provider: ProvisioningProvider
): Promise<NewProvisioningLogEntryInput> {
  return provider === "obsidian"
    ? provisionObsidianFolder(project)
    : provisionGoogleDriveFolder(project);
}

/**
 * 새 프로젝트 생성 시 호출된다. 옵시디언/Drive 폴더 생성을 서로 독립적으로
 * (Promise.allSettled) 시도하고, 성공/실패/건너뜀과 무관하게 항상 이력에
 * 기록한다. 이 함수는 어떤 경우에도 throw하지 않으므로 프로젝트 생성
 * 자체를 실패시키지 않는다.
 */
export async function provisionProjectFolders(
  project: ResearchProject
): Promise<ProvisioningLogEntry[]> {
  const providers: ProvisioningProvider[] = ["obsidian", "google-drive"];
  const settled = await Promise.allSettled(
    providers.map((provider) => provisionFolder(project, provider))
  );

  const entries: NewProvisioningLogEntryInput[] = settled.map((result, i) => {
    if (result.status === "fulfilled") {
      return result.value;
    }
    // provisionObsidianFolder/provisionGoogleDriveFolder는 내부에서 모든
    // 오류를 잡아 반환하므로 이 분기는 사실상 도달하지 않지만, 방어적으로
    // 한 번 더 감싸 어떤 경우에도 로그 기록과 redirect가 막히지 않게 한다.
    return {
      projectId: project.id,
      projectName: project.name,
      provider: providers[i],
      status: "failed",
      message: `예상치 못한 오류: ${
        result.reason instanceof Error
          ? result.reason.message
          : String(result.reason)
      }`,
      attemptedAt: new Date().toISOString(),
    };
  });

  const store = getStore();
  const saved: ProvisioningLogEntry[] = [];
  for (const entry of entries) {
    saved.push(await store.addProvisioningLogEntry(entry));
  }
  return saved;
}

/**
 * 프로젝트 상세 화면의 "다시 시도" 버튼에서 호출된다.
 * ensureFolder 계열 함수가 모두 "있으면 재사용, 없으면 생성" 방식이므로
 * 여러 번 호출해도 폴더가 중복 생성되지 않는다.
 */
export async function retryProjectProvisioning(
  project: ResearchProject,
  provider: ProvisioningProvider
): Promise<ProvisioningLogEntry> {
  const entry = await provisionFolder(project, provider);
  return getStore().addProvisioningLogEntry(entry);
}
