"use server";

import { isReadOnlyDemo, READ_ONLY_MESSAGE } from "@/lib/demoMode";
import { getActionDenial } from "@/lib/auth/dal";

import { revalidatePath } from "next/cache";
import {
  analyzeImportCsv,
  importFingerprint,
  IMPORT_MAX_BYTES,
  type ImportRow,
} from "@/lib/materialImport/importer";
import { getStore } from "@/lib/storage";

// CSV 일괄 등록 서버 액션.
// - 미리보기: CSV를 해석·검증·중복 검사만 하고 아무것도 저장하지 않는다.
// - 최종 등록: 같은 CSV를 서버에서 다시 검사해, 미리보기 때와 결과가 같을 때만 한 번에 저장한다.

export type ImportPreviewRow = Omit<ImportRow, "input">;

export type MaterialImportState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | {
      status: "preview";
      projectId: string;
      projectName: string;
      rows: ImportPreviewRow[];
      counts: { total: number; ok: number; error: number; duplicate: number };
      unknownColumns: string[];
      fingerprint: string;
    }
  | { status: "done"; projectId: string; projectName: string; count: number; skipped: number };

async function prepare(formData: FormData) {
  const projectId = String(formData.get("projectId") ?? "").trim();
  const csvText = String(formData.get("csvText") ?? "");
  if (!projectId) return { error: "자료를 넣을 프로젝트를 선택하세요." } as const;
  const store = getStore();
  const project = await store.getProject(projectId);
  if (!project) return { error: "선택한 프로젝트를 찾을 수 없습니다. 화면을 새로고침하세요." } as const;
  if (new TextEncoder().encode(csvText).length > IMPORT_MAX_BYTES) {
    return { error: `CSV 파일이 너무 큽니다. ${Math.floor(IMPORT_MAX_BYTES / 1024)}KB 이하로 나눠서 올리세요.` } as const;
  }
  const analysis = analyzeImportCsv(csvText, await store.listAllMaterials());
  if (!analysis.ok) return { error: analysis.message } as const;
  return { project, analysis } as const;
}

export async function previewMaterialImportAction(
  _prev: MaterialImportState,
  formData: FormData
): Promise<MaterialImportState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied };
  const prepared = await prepare(formData);
  if ("error" in prepared) return { status: "error", message: prepared.error! };
  const { project, analysis } = prepared;
  return {
    status: "preview",
    projectId: project.id,
    projectName: project.name,
    // 화면에는 저장용 입력값(input)을 보내지 않는다.
    rows: analysis.rows.map((row) => {
      const { input, ...rest } = row;
      void input;
      return rest;
    }),
    counts: analysis.counts,
    unknownColumns: analysis.unknownColumns,
    fingerprint: importFingerprint(analysis.rows),
  };
}

export async function commitMaterialImportAction(
  prev: MaterialImportState,
  formData: FormData
): Promise<MaterialImportState> {
  // 읽기 전용 시연판에서는 저장·외부 호출을 하지 않는다.
  if (isReadOnlyDemo()) return { status: "error", message: READ_ONLY_MESSAGE };
  // 로그인 모드: 서버에서 권한을 다시 확인한다(로컬 모드에서는 항상 허용).
  const authDenied = await getActionDenial("admin");
  if (authDenied) return { status: "error", message: authDenied };
  const prepared = await prepare(formData);
  if ("error" in prepared) return { status: "error", message: prepared.error! };
  const { project, analysis } = prepared;
  const okRows = analysis.rows.filter((r) => r.status === "ok" && r.input);

  // 미리보기 이후 자료가 바뀌었으면(다른 등록·중복 클릭 등) 저장하지 않고 다시 확인하게 한다.
  if (importFingerprint(analysis.rows) !== String(formData.get("fingerprint") ?? "")) {
    return {
      status: "error",
      message:
        okRows.length === 0
          ? "등록할 자료가 없습니다. 이미 등록되었거나 모두 중복·오류입니다. 미리보기를 다시 확인하세요."
          : "미리보기 이후 라이브러리 자료가 바뀌어 등록하지 않았습니다. 미리보기를 다시 실행하세요.",
    };
  }
  if (okRows.length === 0) {
    return { status: "error", message: "등록할 수 있는 자료가 없습니다." };
  }

  try {
    await getStore().createMaterials(project.id, okRows.map((r) => r.input!));
  } catch (err) {
    return {
      status: "error",
      message: `등록 중 오류가 나서 한 건도 저장하지 않았습니다: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  for (const path of ["/library", `/projects/${project.id}`, "/projects", "/dashboard", "/timeline", "/analysis"]) {
    revalidatePath(path);
  }
  void prev;
  return {
    status: "done",
    projectId: project.id,
    projectName: project.name,
    count: okRows.length,
    skipped: analysis.counts.error + analysis.counts.duplicate,
  };
}
