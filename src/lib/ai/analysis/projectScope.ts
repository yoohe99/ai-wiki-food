import type { AiAnalysis } from "@/lib/types";

// 분석 기록이 어느 프로젝트의 기록인지 구분한다(저장 구조는 그대로, 읽을 때만 판단).
// - project: projectId가 있고 그 프로젝트가 지금도 있음 → 그 프로젝트의 기록
// - multi:   projectId가 없고, 분석에 쓴 자료가 둘 이상의 프로젝트에 걸쳐 있음 → 여러 프로젝트 분석
// - none:    projectId가 없고 자료가 한 프로젝트 이하(전체 자료 범위 등)이거나,
//            projectId의 프로젝트가 삭제됨 → 프로젝트 미지정 분석
// 분석 실행 코드는 자료가 모두 한 프로젝트일 때만 projectId를 저장하므로, projectId가 없는 기록을
// 특정 프로젝트의 기록으로 표시하지 않는다.

export type AnalysisProjectScope =
  | { kind: "project"; projectId: string }
  | { kind: "multi"; projectIds: string[] }
  | { kind: "none"; deletedProjectId?: string };

export type AnalysisProjectFilter = "" | "multi" | "none" | { projectId: string };

export function analysisProjectScope(
  analysis: Pick<AiAnalysis, "projectId" | "materialIds">,
  materialProject: ReadonlyMap<string, string>,
  existingProjectIds: ReadonlySet<string>
): AnalysisProjectScope {
  if (analysis.projectId) {
    return existingProjectIds.has(analysis.projectId)
      ? { kind: "project", projectId: analysis.projectId }
      : { kind: "none", deletedProjectId: analysis.projectId };
  }
  const projectIds = [
    ...new Set(
      analysis.materialIds
        .map((id) => materialProject.get(id))
        .filter((id): id is string => !!id && existingProjectIds.has(id))
    ),
  ];
  return projectIds.length >= 2 ? { kind: "multi", projectIds } : { kind: "none" };
}

/** 주소의 ?project= 값 해석. 없는 프로젝트 id면 전체("")로 본다. */
export function parseAnalysisProjectFilter(
  value: unknown,
  existingProjectIds: ReadonlySet<string>
): AnalysisProjectFilter {
  if (value === "multi" || value === "none") return value;
  if (typeof value === "string" && existingProjectIds.has(value)) return { projectId: value };
  return "";
}

export function matchesProjectFilter(scope: AnalysisProjectScope, filter: AnalysisProjectFilter): boolean {
  if (filter === "") return true;
  if (filter === "multi" || filter === "none") return scope.kind === filter;
  return scope.kind === "project" && scope.projectId === filter.projectId;
}

/** 주소에 넣을 값("" | "multi" | "none" | 프로젝트 id) */
export function projectFilterValue(filter: AnalysisProjectFilter): string {
  return typeof filter === "string" ? filter : filter.projectId;
}
