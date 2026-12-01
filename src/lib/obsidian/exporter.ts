import { mkdir, writeFile } from "fs/promises";
import { assertWritable } from "@/lib/demoMode";
import path from "path";
import type { ResearchMaterial, ResearchProject } from "@/lib/types";
import { sanitizeFolderName } from "@/lib/obsidian/paths";
import type {
  ObsidianExportResult,
  ObsidianFileResult,
} from "@/lib/obsidian/types";
import { checkVaultPath } from "@/lib/obsidian/validate";

// 파일명과 마크다운 생성 함수는 Google Drive 내보내기(src/lib/googleDrive)에서도
// 동일한 내용을 그대로 재사용하기 위해 export한다. 로직 자체는 변경하지 않는다.
export const PROJECT_INFO_FILE = "프로젝트 정보.md";
export const RESEARCH_MEMO_FILE = "연구 메모.md";
export const MATERIALS_FILE = "논문 자료.md";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export const AI_DRAFTS_FOLDER_NAME = "AI 초안";

export function getProjectFolderPath(
  vaultPath: string,
  project: Pick<ResearchProject, "id" | "name">
): string {
  return path.join(
    vaultPath,
    "AI-WIKI",
    sanitizeFolderName(project.name) || project.id
  );
}

/**
 * 프로젝트 생성 시 자동으로 호출되는 폴더 구조 준비 함수.
 * 프로젝트 폴더와 그 아래 "AI 초안" 하위 폴더만 만들고, 마크다운 파일은
 * 전혀 건드리지 않는다(파일 내보내기는 기존처럼 수동 버튼으로만 동작).
 * 이미 폴더가 있으면 mkdir(recursive: true)가 아무 일도 하지 않으므로
 * 재시도해도 안전하다.
 */
export async function ensureObsidianProjectFolderStructure(
  vaultPath: string,
  project: Pick<ResearchProject, "id" | "name">
): Promise<string> {
  assertWritable(); // 시연판에서는 Obsidian Vault에 쓰지 않는다
  const trimmedVaultPath = vaultPath.trim();
  if (!trimmedVaultPath) {
    throw new Error(
      "옵시디언 저장 경로가 설정되어 있지 않습니다. 설정 화면에서 경로를 먼저 지정하세요."
    );
  }

  const pathCheck = await checkVaultPath(trimmedVaultPath);
  if (!pathCheck.ok) {
    throw new Error(pathCheck.message);
  }

  const projectFolderPath = getProjectFolderPath(trimmedVaultPath, project);
  await mkdir(projectFolderPath, { recursive: true });
  await mkdir(path.join(projectFolderPath, AI_DRAFTS_FOLDER_NAME), {
    recursive: true,
  });

  return projectFolderPath;
}

export function buildProjectInfoMarkdown(project: ResearchProject): string {
  return `# ${project.name}

- 연구 주제: ${project.topic}
- 생성일: ${formatDate(project.createdAt)}

## 설명

${project.description || "_설명이 입력되지 않았습니다._"}

---
_AI WIKI에서 생성된 프로젝트 정보 파일입니다._
`;
}

export function buildResearchMemoMarkdown(
  project: ResearchProject,
  materials: ResearchMaterial[]
): string {
  const memoSections = materials
    .filter((m) => m.memo)
    .map((m) => `## ${m.title}\n\n${m.memo}`)
    .join("\n\n");

  return `# ${project.name} — 연구 메모

${memoSections || "_아직 작성된 연구 메모가 없습니다. 이 파일에 자유롭게 메모를 작성하세요._"}
`;
}

export function buildMaterialsMarkdown(
  project: ResearchProject,
  materials: ResearchMaterial[]
): string {
  if (materials.length === 0) {
    return `# ${project.name} — 논문 자료\n\n_아직 등록된 연구 자료가 없습니다._\n`;
  }

  const sections = materials
    .map((m) => {
      const keywords = m.keywords
        ? m.keywords
            .split(",")
            .map((k) => k.trim())
            .filter(Boolean)
            .join(", ")
        : "-";

      return `## ${m.title}

- 저자: ${m.authors || "-"}
- 발행 연도: ${m.year || "-"}
- 키워드: ${keywords}
- 등록일: ${formatDate(m.createdAt)}

### 초록

${m.abstract || "_초록 없음_"}`;
    })
    .join("\n\n---\n\n");

  return `# ${project.name} — 논문 자료\n\n${sections}\n`;
}

/**
 * 파일이 이미 존재하면 절대 덮어쓰지 않는다.
 * "wx" 플래그로 생성과 존재 확인을 원자적으로 처리해 경쟁 상태를 막는다.
 */
async function writeIfNotExists(
  filePath: string,
  content: string
): Promise<ObsidianFileResult> {
  const fileName = path.basename(filePath);
  try {
    await writeFile(filePath, content, { encoding: "utf-8", flag: "wx" });
    return { fileName, status: "created", message: "새 파일로 생성했습니다." };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      return {
        fileName,
        status: "skipped",
        message: "이미 존재하는 파일이라 기존 내용을 보존하고 건너뛰었습니다.",
      };
    }
    return {
      fileName,
      status: "error",
      message: `파일을 저장하지 못했습니다: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}

export async function exportProjectToObsidian(
  vaultPath: string,
  project: ResearchProject,
  materials: ResearchMaterial[]
): Promise<ObsidianExportResult> {
  assertWritable(); // 시연판에서는 Obsidian Vault에 쓰지 않는다
  const trimmedVaultPath = vaultPath.trim();

  if (!trimmedVaultPath) {
    return {
      success: false,
      files: [],
      message:
        "옵시디언 저장 경로가 설정되어 있지 않습니다. 설정 화면에서 경로를 먼저 지정하세요.",
    };
  }

  const pathCheck = await checkVaultPath(trimmedVaultPath);
  if (!pathCheck.ok) {
    return { success: false, files: [], message: pathCheck.message };
  }

  const projectFolderPath = getProjectFolderPath(trimmedVaultPath, project);

  try {
    await mkdir(projectFolderPath, { recursive: true });
  } catch (err) {
    return {
      success: false,
      files: [],
      message: `프로젝트 폴더를 생성하지 못했습니다: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }

  const files: ObsidianFileResult[] = [
    await writeIfNotExists(
      path.join(projectFolderPath, PROJECT_INFO_FILE),
      buildProjectInfoMarkdown(project)
    ),
    await writeIfNotExists(
      path.join(projectFolderPath, RESEARCH_MEMO_FILE),
      buildResearchMemoMarkdown(project, materials)
    ),
    await writeIfNotExists(
      path.join(projectFolderPath, MATERIALS_FILE),
      buildMaterialsMarkdown(project, materials)
    ),
  ];

  const hasError = files.some((f) => f.status === "error");
  const allSkipped = files.every((f) => f.status === "skipped");

  return {
    success: !hasError,
    projectFolderPath,
    files,
    message: hasError
      ? "일부 파일을 저장하지 못했습니다. 아래 상세 내용을 확인하세요."
      : allSkipped
        ? "모든 파일이 이미 존재하여 기존 내용을 그대로 보존했습니다."
        : "옵시디언 폴더에 저장을 완료했습니다.",
  };
}
