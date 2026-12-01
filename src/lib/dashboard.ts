import {
  MATERIAL_STATUS_LABEL,
  MATERIAL_TYPE_LABEL,
  materialYear,
} from "@/lib/materials";
import type {
  MaterialStatus,
  MaterialType,
  ResearchMaterial,
  ResearchProject,
} from "@/lib/types";

// 대시보드 통계 계산. 화면과 분리된 순수 함수라 저장된 데이터를 바꾸지 않고, 같은 입력이면 같은 결과를 낸다.

export type TypeKey = MaterialType | "unspecified";

// 자료 유형별 색. 유형마다 고정된 색을 써서, 어느 차트에서든 같은 유형은 같은 색이다.
// 전체 화면(버튼·링크 등)은 navy 중심의 절제된 팔레트를 쓰지만, 이 차트 색상만은
// 예외로 둔다 — 한 화면에 최대 9개 유형을 동시에 구분해야 해서, 색을 4개 이하로
// 줄이면 오히려 항목을 구분하기 어려워 가독성이 떨어지기 때문이다. 대신 채도와
// 명도를 비슷하게 맞춘 톤-온-톤 팔레트로 통일해, 색이 여러 개라도 차분하고
// 하나의 디자인처럼 보이게 한다. (미지정은 범주색이 아닌 중립 회색.)
export const TYPE_COLOR: Record<TypeKey, string> = {
  "journal-article": "#4c72a6",
  thesis: "#c17a3d",
  news: "#3d9e9e",
  book: "#c9a23d",
  report: "#b4607e",
  web: "#6f9e5a",
  video: "#7d6dae",
  other: "#a65656",
  unspecified: "#94a3b8",
};

export const TYPE_KEYS: TypeKey[] = [
  ...(Object.keys(MATERIAL_TYPE_LABEL) as MaterialType[]),
  "unspecified",
];

export function typeLabel(key: TypeKey): string {
  return key === "unspecified" ? "유형 미지정" : MATERIAL_TYPE_LABEL[key];
}

export interface CountItem<K extends string = string> {
  key: K;
  label: string;
  count: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt?: string;
  materialCount: number;
  byType: CountItem<TypeKey>[]; // 0건인 유형은 제외
  latestMaterialAt: string | null; // 가장 최근 자료 등록일, 자료가 없으면 null
}

export interface RecentMaterial {
  id: string;
  title: string;
  authors: string;
  year: string;
  materialType: MaterialType | null;
  projectId: string;
  projectName: string | null;
  createdAt: string;
}

export interface DashboardStats {
  totals: {
    projects: number;
    materials: number;
    journalArticles: number;
    news: number;
    booksAndOthers: number; // 학술논문·뉴스 기사를 뺀 나머지(유형 미지정 포함)
    reviewing: number;
    cited: number;
  };
  byType: CountItem<TypeKey>[]; // 고정 순서, 0건 포함
  byYear: CountItem[]; // 오래된 연도부터, 자료가 있는 연도만
  noYear: number; // 발행 연도가 없는(또는 연도로 시작하지 않는) 자료 수
  byStatus: CountItem<MaterialStatus>[]; // 고정 순서, 0건 포함
  byRelevance: CountItem[]; // 1~5점, 0건 포함
  unrated: number; // 관련도 미평가 자료 수 (어느 점수에도 넣지 않음)
  projects: ProjectSummary[];
  recent: RecentMaterial[];
}

function countByType(materials: ResearchMaterial[]): CountItem<TypeKey>[] {
  const counts = new Map<TypeKey, number>();
  for (const material of materials) {
    const key: TypeKey = material.materialType ?? "unspecified";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return TYPE_KEYS.map((key) => ({
    key,
    label: typeLabel(key),
    count: counts.get(key) ?? 0,
  }));
}

export function computeDashboardStats(
  projects: ResearchProject[],
  materials: ResearchMaterial[],
  recentLimit = 5
): DashboardStats {
  const byType = countByType(materials);
  const typeCount = (key: TypeKey) =>
    byType.find((item) => item.key === key)?.count ?? 0;

  const yearCounts = new Map<string, number>();
  let noYear = 0;
  for (const material of materials) {
    const year = materialYear(material);
    if (year) yearCounts.set(year, (yearCounts.get(year) ?? 0) + 1);
    else noYear += 1;
  }
  const byYear = [...yearCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, count]) => ({ key: year, label: year, count }));

  const byStatus = (Object.keys(MATERIAL_STATUS_LABEL) as MaterialStatus[]).map(
    (status) => ({
      key: status,
      label: MATERIAL_STATUS_LABEL[status],
      count: materials.filter((m) => m.status === status).length,
    })
  );

  const byRelevance = [1, 2, 3, 4, 5].map((score) => ({
    key: String(score),
    label: `${score}점`,
    count: materials.filter((m) => m.relevance === score).length,
  }));
  const unrated = materials.filter((m) => m.relevance === null).length;

  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  const projectSummaries: ProjectSummary[] = projects.map((project) => {
    const own = materials.filter((m) => m.projectId === project.id);
    const latest = own.reduce<string | null>(
      (max, m) => (max === null || m.createdAt > max ? m.createdAt : max),
      null
    );
    return {
      id: project.id,
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      materialCount: own.length,
      byType: countByType(own).filter((item) => item.count > 0),
      latestMaterialAt: latest,
    };
  });

  const recent = [...materials]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, recentLimit)
    .map((m) => ({
      id: m.id,
      title: m.title,
      authors: m.authors,
      year: m.year,
      materialType: m.materialType,
      projectId: m.projectId,
      projectName: projectNames.get(m.projectId) ?? null,
      createdAt: m.createdAt,
    }));

  const journalArticles = typeCount("journal-article");
  const news = typeCount("news");

  return {
    totals: {
      projects: projects.length,
      materials: materials.length,
      journalArticles,
      news,
      booksAndOthers: materials.length - journalArticles - news,
      reviewing: byStatus.find((s) => s.key === "reviewing")?.count ?? 0,
      cited: byStatus.find((s) => s.key === "cited")?.count ?? 0,
    },
    byType,
    byYear,
    noYear,
    byStatus,
    byRelevance,
    unrated,
    projects: projectSummaries,
    recent,
  };
}
