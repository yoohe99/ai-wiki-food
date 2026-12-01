"use server";

import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getActionDenial } from "@/lib/auth/dal";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { getStore } from "@/lib/storage";
import { storeErrorMessage } from "@/lib/storage/supabaseStore";
import { finalizeCitations } from "@/lib/thesis/citations";
import type {
  ThesisDocumentInput,
  ThesisSection,
  ThesisSectionType,
} from "@/lib/types";

export interface SaveThesisActionState {
  status: "idle" | "success" | "error";
  message: string;
}

function parseSections(raw: string): ThesisSection[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item, index) => {
      const type: ThesisSectionType = item.type === "section" ? "section" : "chapter";
      return {
        id: typeof item.id === "string" && item.id ? item.id : `section-${index}`,
        type,
        heading: typeof item.heading === "string" ? item.heading.trim() : "",
        body: typeof item.body === "string" ? item.body : "",
        // 인용 자료(STEP 10-8). 정리는 finalizeCitations가 한다.
        ...(Array.isArray(item.citedMaterialIds)
          ? { citedMaterialIds: item.citedMaterialIds.filter((x): x is string => typeof x === "string") }
          : {}),
      };
    });
}

export async function saveThesisAction(
  projectId: string,
  prevState: SaveThesisActionState,
  formData: FormData
): Promise<SaveThesisActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("personal");
  if (authDenied) return { status: "error", message: authDenied };
  const project = await getStore().getProject(projectId);
  if (!project) {
    return { status: "error", message: "프로젝트를 찾을 수 없습니다." };
  }

  const title = String(formData.get("title") ?? "").trim();
  const author = String(formData.get("author") ?? "").trim();
  const department = String(formData.get("department") ?? "").trim();
  const advisor = String(formData.get("advisor") ?? "").trim();
  const submittedAt = String(formData.get("submittedAt") ?? "").trim();
  // 인용 번호표(STEP 10-8). 형식이 깨졌으면 빈 번호표로 보고, 절의 인용 자료로 다시 만든다.
  let registryRaw: unknown = [];
  try {
    registryRaw = JSON.parse(String(formData.get("citationRegistryJson") ?? "[]"));
  } catch {
    registryRaw = [];
  }
  const { sections, citationRegistry } = finalizeCitations(
    parseSections(String(formData.get("sectionsJson") ?? "[]")),
    registryRaw
  );

  try {
    await getStore().saveThesis({
      projectId,
      title,
      author,
      department,
      advisor,
      submittedAt,
      sections,
      // 인용 정보가 없으면 필드를 만들지 않는다(예전 형식 그대로).
      ...(citationRegistry ? { citationRegistry } : {}),
    });
  } catch (err) {
    const message = storeErrorMessage(err);
    if (message) return { status: "error", message };
    throw err;
  }

  revalidatePath(`/projects/${projectId}/thesis`);

  return { status: "success", message: "논문 정보를 저장했습니다." };
}

export interface AddDraftSectionActionState {
  status: "idle" | "success" | "error";
  message: string;
}

/**
 * AI 글쓰기 화면에서 생성된 초안을 선택한 프로젝트의 논문에 새 섹션으로
 * 추가한다. 기존 표지 정보와 섹션은 절대 건드리지 않고, 배열 끝에
 * 하나만 추가한다(덮어쓰기 없음).
 */
export async function addDraftSectionToThesisAction(
  prevState: AddDraftSectionActionState,
  formData: FormData
): Promise<AddDraftSectionActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("personal");
  if (authDenied) return { status: "error", message: authDenied };
  const projectId = String(formData.get("projectId") ?? "").trim();
  const sectionType: ThesisSectionType =
    formData.get("sectionType") === "section" ? "section" : "chapter";
  const heading = String(formData.get("heading") ?? "").trim();
  const body = String(formData.get("body") ?? "");

  if (!projectId) {
    return { status: "error", message: "추가할 프로젝트를 선택하세요." };
  }
  if (!heading) {
    return { status: "error", message: "섹션 제목을 입력하세요." };
  }
  if (!body.trim()) {
    return { status: "error", message: "추가할 본문 내용이 없습니다." };
  }

  const store = getStore();
  const project = await store.getProject(projectId);
  if (!project) {
    return { status: "error", message: "프로젝트를 찾을 수 없습니다." };
  }

  const existing = await store.getThesis(projectId);
  const newSection: ThesisSection = {
    id: randomUUID(),
    type: sectionType,
    heading,
    body,
  };

  const updated: ThesisDocumentInput = {
    projectId,
    title: existing?.title ?? project.name,
    author: existing?.author ?? "",
    department: existing?.department ?? "",
    advisor: existing?.advisor ?? "",
    submittedAt: existing?.submittedAt ?? "",
    sections: [...(existing?.sections ?? []), newSection],
    // 기존 인용 번호표를 그대로 이어 간다(STEP 10-8). 없으면 만들지 않는다.
    ...(existing?.citationRegistry ? { citationRegistry: existing.citationRegistry } : {}),
  };

  try {
    await store.saveThesis(updated);
  } catch (err) {
    const message = storeErrorMessage(err);
    if (message) return { status: "error", message };
    throw err;
  }

  revalidatePath(`/projects/${projectId}/thesis`);

  return {
    status: "success",
    message: `"${heading}" 섹션을 논문에 추가했습니다.`,
  };
}
