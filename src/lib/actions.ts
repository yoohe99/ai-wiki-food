"use server";

import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getActionDenial } from "@/lib/auth/dal";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getStore } from "@/lib/storage";
import { storeErrorMessage } from "@/lib/storage/supabaseStore";
import { provisionProjectFolders } from "@/lib/provisioning/service";
import {
  normalizeDoi,
  parseMaterialLanguage,
  parseMaterialRelevance,
  parseMaterialStatus,
  parseMaterialType,
} from "@/lib/materials";
import type { NewResearchMaterialInput } from "@/lib/types";

export async function createProjectAction(formData: FormData) {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) redirect("/projects?notice=read-only");
  if (await getActionDenial("admin")) redirect("/forbidden");
  const name = String(formData.get("name") ?? "").trim();
  const topic = String(formData.get("topic") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();

  if (!name || !topic) {
    throw new Error("프로젝트명과 연구 주제는 필수 입력 항목입니다.");
  }

  // 저장 실패(권한·용량 등)는 오류 화면 대신 안내 문구로 보여 준다.
  let project;
  try {
    project = await getStore().createProject({ name, topic, description });
  } catch (err) {
    if (storeErrorMessage(err)) redirect("/projects?notice=store-write-failed");
    throw err;
  }

  // 옵시디언/Google Drive 폴더 자동 생성은 완전히 best-effort로 동작한다.
  // provisionProjectFolders는 내부에서 모든 오류를 잡아 이력으로 남기므로
  // 여기서 실패하더라도 프로젝트 생성 자체(redirect)는 항상 성공한다.
  try {
    await provisionProjectFolders(project);
  } catch {
    // provisionProjectFolders가 설계상 throw하지 않지만, 방어적으로 한 번 더 무시한다.
  }

  revalidatePath("/projects");
  revalidatePath("/history");
  redirect(`/projects/${project.id}`);
}

/**
 * 자료 수정·삭제 후 돌아갈 주소. 폼의 returnTo 값이 라이브러리 화면(/library, 검색 조건 포함)일
 * 때만 그리로 보내고, 그 외에는 프로젝트 상세 화면으로 보낸다(외부 주소로 이동하지 않도록 제한).
 */
function materialReturnPath(
  formData: FormData | undefined,
  projectId: string,
  notice: string,
  hash = ""
): string {
  const returnTo = String(formData?.get("returnTo") ?? "");
  const url = /^\/library(\?[^#]*)?$/.test(returnTo)
    ? new URL(returnTo, "http://local")
    : new URL(`/projects/${projectId}`, "http://local");
  url.searchParams.set("notice", notice);
  return `${url.pathname}${url.search}${hash}`;
}

// 연구 자료 등록 폼의 입력칸 이름. 오류가 나면 입력값을 그대로 돌려줘 다시 채운다.
const MATERIAL_FORM_FIELDS = [
  "title",
  "authors",
  "materialType",
  "language",
  "year",
  "source",
  "url",
  "abstract",
  "keywords",
  "tags",
  "relevance",
  "status",
  "memo",
  "excerpt",
  "chapterSection",
  // 상세 서지정보(STEP 10-4)
  "journalName",
  "volume",
  "issue",
  "pages",
  "doi",
  "publisher",
  "publicationPlace",
] as const;

export type MaterialFormField = (typeof MATERIAL_FORM_FIELDS)[number];

export interface SaveMaterialActionState {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors?: Partial<Record<MaterialFormField, string>>;
  values?: Partial<Record<MaterialFormField, string>>;
}

// 폼 입력값을 읽고 검증한다. 등록과 수정이 같은 규칙을 쓴다.
function readMaterialForm(formData: FormData): {
  values: Partial<Record<MaterialFormField, string>>;
  fieldErrors: Partial<Record<MaterialFormField, string>>;
  input: NewResearchMaterialInput;
} {
  const values: Partial<Record<MaterialFormField, string>> = {};
  for (const field of MATERIAL_FORM_FIELDS) {
    values[field] = String(formData.get(field) ?? "").trim();
  }
  const get = (field: MaterialFormField) => values[field] ?? "";

  // 선택지 항목은 기존 parse 함수로 검증한다. 비어 있으면 미지정/기본값이지만,
  // 값이 있는데 parse 결과가 null이면 허용되지 않은 값이므로 저장하지 않는다.
  const materialType = parseMaterialType(get("materialType"));
  const language = parseMaterialLanguage(get("language"));
  const relevance = parseMaterialRelevance(get("relevance"));
  const status = parseMaterialStatus(get("status"));

  const fieldErrors: Partial<Record<MaterialFormField, string>> = {};
  if (!get("title")) {
    fieldErrors.title = "자료 제목을 입력하세요.";
  }
  if (get("materialType") && !materialType) {
    fieldErrors.materialType = "목록에 있는 자료 유형을 선택하세요.";
  }
  if (get("language") && !language) {
    fieldErrors.language = "목록에 있는 언어를 선택하세요.";
  }
  if (get("relevance") && !relevance) {
    fieldErrors.relevance = "연구 관련도는 1~5점 중에서 선택하세요.";
  }
  if (get("status") && status !== get("status")) {
    fieldErrors.status = "목록에 있는 연구 상태를 선택하세요.";
  }
  if (get("year") && !/^\d{4}/.test(get("year"))) {
    fieldErrors.year = "발행 연도는 2023처럼 네 자리 연도로 시작해야 합니다.";
  }
  if (get("url") && !/^https?:\/\/\S+$/i.test(get("url"))) {
    fieldErrors.url = "URL은 http:// 또는 https://로 시작해야 합니다.";
  }
  // DOI는 접두어(https://doi.org/, doi:)를 떼고 저장한다. 형식이 아니면 저장하지 않고 안내한다.
  const doi = get("doi") ? normalizeDoi(get("doi")) : "";
  if (doi === null) {
    fieldErrors.doi = "DOI 형식이 아닙니다. 10.1234/abcd, https://doi.org/10.1234/abcd, doi:10.1234/abcd 중 하나로 입력하세요.";
  }

  return {
    values,
    fieldErrors,
    input: {
      title: get("title"),
      authors: get("authors"),
      year: get("year"),
      keywords: get("keywords"),
      abstract: get("abstract"),
      memo: get("memo"),
      materialType,
      language,
      source: get("source"),
      url: get("url"),
      tags: get("tags"),
      relevance,
      status,
      excerpt: get("excerpt"),
      chapterSection: get("chapterSection"),
      journalName: get("journalName"),
      volume: get("volume"),
      issue: get("issue"),
      pages: get("pages"),
      doi: doi ?? "",
      publisher: get("publisher"),
      publicationPlace: get("publicationPlace"),
    },
  };
}

export async function saveMaterialAction(
  projectId: string,
  prevState: SaveMaterialActionState,
  formData: FormData
): Promise<SaveMaterialActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE, values: readMaterialForm(formData).values };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied, values: readMaterialForm(formData).values };
  const project = await getStore().getProject(projectId);
  if (!project) {
    return { status: "error", message: "프로젝트를 찾을 수 없습니다." };
  }

  const { values, fieldErrors, input } = readMaterialForm(formData);
  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "입력 내용을 확인해 주세요.",
      fieldErrors,
      values,
    };
  }

  let material;
  try {
    material = await getStore().createMaterial(projectId, input);
  } catch (err) {
    const message = storeErrorMessage(err);
    if (message) return { status: "error", message, values: readMaterialForm(formData).values };
    throw err;
  }

  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/library");

  return {
    status: "success",
    message: `「${material.title}」 자료를 저장했습니다.`,
  };
}

export async function updateMaterialAction(
  projectId: string,
  materialId: string,
  prevState: SaveMaterialActionState,
  formData: FormData
): Promise<SaveMaterialActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE, values: readMaterialForm(formData).values };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied, values: readMaterialForm(formData).values };
  const existing = await getStore().getMaterial(materialId);
  if (!existing || existing.projectId !== projectId) {
    return { status: "error", message: "수정할 자료를 찾을 수 없습니다." };
  }

  const { values, fieldErrors, input } = readMaterialForm(formData);
  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "입력 내용을 확인해 주세요.",
      fieldErrors,
      values,
    };
  }

  try {
    await getStore().updateMaterial(materialId, input);
  } catch (err) {
    const message = storeErrorMessage(err);
    if (message) return { status: "error", message, values: readMaterialForm(formData).values };
    throw err;
  }

  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/library");
  redirect(
    materialReturnPath(
      formData,
      projectId,
      "material-updated",
      `#material-${materialId}`
    )
  );
}

// 삭제는 id와 프로젝트가 모두 일치하는 자료 한 건에만 적용한다.
export async function deleteMaterialAction(
  projectId: string,
  materialId: string,
  formData?: FormData
) {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) redirect(materialReturnPath(formData, projectId, "read-only"));
  if (await getActionDenial("admin")) redirect("/forbidden");
  const existing = await getStore().getMaterial(materialId);
  if (existing && existing.projectId === projectId) {
    let failed = false;
    try {
      await getStore().deleteMaterial(materialId);
    } catch (err) {
      if (!storeErrorMessage(err)) throw err;
      failed = true;
    }
    if (failed) redirect(materialReturnPath(formData, projectId, "store-write-failed"));
  }

  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/library");
  redirect(materialReturnPath(formData, projectId, "material-deleted"));
}

export interface SaveProjectActionState {
  status: "idle" | "error";
  message: string;
  fieldErrors?: Partial<Record<"name" | "topic", string>>;
  values?: { name: string; topic: string; description: string };
}

export async function updateProjectAction(
  projectId: string,
  prevState: SaveProjectActionState,
  formData: FormData
): Promise<SaveProjectActionState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied };
  const values = {
    name: String(formData.get("name") ?? "").trim(),
    topic: String(formData.get("topic") ?? "").trim(),
    description: String(formData.get("description") ?? "").trim(),
  };

  const fieldErrors: SaveProjectActionState["fieldErrors"] = {};
  if (!values.name) {
    fieldErrors.name = "프로젝트명을 입력하세요.";
  }
  if (!values.topic) {
    fieldErrors.topic = "연구 주제를 입력하세요.";
  }
  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "입력 내용을 확인해 주세요.",
      fieldErrors,
      values,
    };
  }

  let project;
  try {
    project = await getStore().updateProject(projectId, values);
  } catch (err) {
    const message = storeErrorMessage(err);
    if (message) return { status: "error", message, values };
    throw err;
  }
  if (!project) {
    return { status: "error", message: "수정할 프로젝트를 찾을 수 없습니다.", values };
  }

  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/library");
  redirect(`/projects/${projectId}?notice=project-updated`);
}

/**
 * 프로젝트 삭제. 사용자가 확인란에 프로젝트명을 정확히 입력해야만 진행한다.
 * 연결 자료·학위논문은 함께 지워지지만 저장소가 먼저 data/trash/에 보관 파일로 남긴다.
 */
export async function deleteProjectAction(projectId: string, formData: FormData) {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) redirect(`/projects/${projectId}?notice=read-only`);
  if (await getActionDenial("admin")) redirect("/forbidden");
  const project = await getStore().getProject(projectId);
  if (!project) {
    redirect("/projects");
  }

  const confirmName = String(formData.get("confirmName") ?? "").trim();
  if (confirmName !== project.name.trim()) {
    redirect(`/projects/${projectId}?notice=project-delete-cancelled`);
  }

  // 사용자 논문이 남은 프로젝트(Supabase)나 저장 실패는 안내 문구로 돌려보낸다.
  let failure: string | null = null;
  try {
    await getStore().deleteProject(projectId);
  } catch (err) {
    if (!storeErrorMessage(err)) throw err;
    failure = (err as { code?: string }).code === "23503" ? "project-delete-has-theses" : "store-write-failed";
  }
  if (failure) redirect(`/projects/${projectId}?notice=${failure}`);

  revalidatePath("/projects");
  revalidatePath("/library");
  revalidatePath("/history");
  revalidatePath("/write");
  redirect("/projects?notice=project-deleted");
}
