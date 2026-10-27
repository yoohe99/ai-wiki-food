"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getStore } from "@/lib/storage";
import { provisionProjectFolders } from "@/lib/provisioning/service";

export async function createProjectAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const topic = String(formData.get("topic") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();

  if (!name || !topic) {
    throw new Error("프로젝트명과 연구 주제는 필수 입력 항목입니다.");
  }

  const project = await getStore().createProject({ name, topic, description });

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

export async function createMaterialAction(
  projectId: string,
  formData: FormData
) {
  const title = String(formData.get("title") ?? "").trim();
  const authors = String(formData.get("authors") ?? "").trim();
  const year = String(formData.get("year") ?? "").trim();
  const keywords = String(formData.get("keywords") ?? "").trim();
  const abstract = String(formData.get("abstract") ?? "").trim();
  const memo = String(formData.get("memo") ?? "").trim();

  if (!title) {
    throw new Error("논문 제목은 필수 입력 항목입니다.");
  }

  await getStore().createMaterial(projectId, {
    title,
    authors,
    year,
    keywords,
    abstract,
    memo,
  });

  revalidatePath(`/projects/${projectId}`);
}
