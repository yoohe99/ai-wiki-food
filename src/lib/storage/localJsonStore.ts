import { randomUUID } from "crypto";
import { mkdir, readFile, rename, writeFile } from "fs/promises";
import path from "path";
import type {
  DeletedProjectBundle,
  NewProvisioningLogEntryInput,
  NewResearchMaterialInput,
  NewResearchProjectInput,
  ProvisioningLogEntry,
  ResearchMaterial,
  ResearchProject,
  ThesisDocument,
  ThesisDocumentInput,
} from "@/lib/types";
import type { DataStore } from "@/lib/storage/types";
import {
  normalizeMaterial,
  parseMaterialLanguage,
  parseMaterialRelevance,
  parseMaterialStatus,
  parseMaterialType,
} from "@/lib/materials";

interface DbShape {
  projects: ResearchProject[];
  materials: ResearchMaterial[];
  // 기존 db.json에는 없던 필드. 읽을 때 없으면 빈 배열로 취급해 하위 호환을 유지한다.
  provisioningLog?: ProvisioningLogEntry[];
  // 역시 기존 db.json에는 없던 필드. 프로젝트당 1개씩, projectId로 식별한다.
  theses?: ThesisDocument[];
}

const DB_DIR = path.join(process.cwd(), "data");
const DB_FILE = path.join(DB_DIR, "db.json");
// 삭제한 프로젝트·자료를 지우기 전에 JSON 파일로 남겨 두는 보관 폴더.
const TRASH_DIR = path.join(DB_DIR, "trash");

const EMPTY_DB: DbShape = {
  projects: [],
  materials: [],
  provisioningLog: [],
  theses: [],
};

async function readDb(): Promise<DbShape> {
  try {
    const raw = await readFile(DB_FILE, "utf-8");
    const parsed = JSON.parse(raw) as DbShape;
    return {
      projects: parsed.projects ?? [],
      materials: parsed.materials ?? [],
      provisioningLog: parsed.provisioningLog ?? [],
      theses: parsed.theses ?? [],
    };
  } catch (err) {
    // 파일이 아직 없을 때(최초 실행)만 빈 저장소로 시작한다. 파일이 깨졌는데 빈 값으로
    // 이어가면 다음 저장 때 기존 데이터를 덮어쓰므로, 그 외 오류는 그대로 알린다.
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return structuredClone(EMPTY_DB);
    }
    throw new Error(
      `data/db.json을 읽지 못했습니다. 파일을 직접 확인하세요: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }
}

async function writeDb(db: DbShape): Promise<void> {
  await mkdir(DB_DIR, { recursive: true });
  // 임시 파일에 다 쓴 뒤 교체해, 저장 도중 중단돼도 db.json이 반쯤 쓰인 상태로 남지 않게 한다.
  const tmpFile = `${DB_FILE}.${randomUUID()}.tmp`;
  await writeFile(tmpFile, JSON.stringify(db, null, 2), "utf-8");
  await rename(tmpFile, DB_FILE);
}

async function writeTrashFile(
  kind: "project" | "material",
  id: string,
  payload: unknown
): Promise<string> {
  await mkdir(TRASH_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const fileName = `${stamp}_${kind}_${id}.json`;
  await writeFile(
    path.join(TRASH_DIR, fileName),
    JSON.stringify({ deletedAt: new Date().toISOString(), kind, data: payload }, null, 2),
    "utf-8"
  );
  return path.join("data", "trash", fileName);
}

// 자료 입력값을 저장 형태로 바꾼다. 선택지 항목은 검증 함수로 걸러 잘못된 값이 들어가지 않게 한다.
function buildMaterialFields(input: NewResearchMaterialInput) {
  return {
    title: input.title.trim(),
    authors: input.authors.trim(),
    year: input.year.trim(),
    keywords: input.keywords.trim(),
    abstract: input.abstract.trim(),
    memo: input.memo.trim(),
    materialType: parseMaterialType(input.materialType),
    language: parseMaterialLanguage(input.language),
    source: (input.source ?? "").trim(),
    url: (input.url ?? "").trim(),
    tags: (input.tags ?? "").trim(),
    relevance: parseMaterialRelevance(input.relevance),
    status: parseMaterialStatus(input.status),
    excerpt: (input.excerpt ?? "").trim(),
    chapterSection: (input.chapterSection ?? "").trim(),
  };
}

/**
 * 로컬 JSON 파일 기반 저장소.
 * 1인 연구자가 로컬에서 바로 사용할 수 있도록 별도 DB 서버 없이 동작한다.
 */
export class LocalJsonStore implements DataStore {
  async listProjects(): Promise<ResearchProject[]> {
    const db = await readDb();
    return [...db.projects].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  async getProject(id: string): Promise<ResearchProject | undefined> {
    const db = await readDb();
    return db.projects.find((p) => p.id === id);
  }

  async createProject(
    input: NewResearchProjectInput
  ): Promise<ResearchProject> {
    const db = await readDb();
    const project: ResearchProject = {
      id: randomUUID(),
      name: input.name.trim(),
      topic: input.topic.trim(),
      description: input.description.trim(),
      createdAt: new Date().toISOString(),
    };
    db.projects.push(project);
    await writeDb(db);
    return project;
  }

  async updateProject(
    id: string,
    input: NewResearchProjectInput
  ): Promise<ResearchProject | undefined> {
    const db = await readDb();
    const index = db.projects.findIndex((p) => p.id === id);
    if (index < 0) {
      return undefined;
    }
    // id·생성일 등 기존 값은 유지하고 입력 항목만 바꾼다.
    const project: ResearchProject = {
      ...db.projects[index],
      name: input.name.trim(),
      topic: input.topic.trim(),
      description: input.description.trim(),
      updatedAt: new Date().toISOString(),
    };
    db.projects[index] = project;
    await writeDb(db);
    return project;
  }

  /**
   * 프로젝트와 연결된 자료·학위논문을 함께 삭제한다.
   * 지우기 전에 프로젝트·자료·논문·생성 이력 전체를 data/trash/에 보관 파일로 먼저 저장하고,
   * 보관에 실패하면 아무것도 지우지 않는다. 생성 이력은 기록이므로 db.json에도 그대로 둔다.
   */
  async deleteProject(
    id: string
  ): Promise<{ bundle: DeletedProjectBundle; trashFile: string } | undefined> {
    const db = await readDb();
    const project = db.projects.find((p) => p.id === id);
    if (!project) {
      return undefined;
    }

    const bundle: DeletedProjectBundle = {
      project,
      materials: db.materials.filter((m) => m.projectId === id),
      thesis: (db.theses ?? []).find((t) => t.projectId === id),
      provisioningLog: (db.provisioningLog ?? []).filter(
        (entry) => entry.projectId === id
      ),
    };
    const trashFile = await writeTrashFile("project", id, bundle);

    db.projects = db.projects.filter((p) => p.id !== id);
    db.materials = db.materials.filter((m) => m.projectId !== id);
    db.theses = (db.theses ?? []).filter((t) => t.projectId !== id);
    await writeDb(db);
    return { bundle, trashFile };
  }

  async listMaterials(projectId: string): Promise<ResearchMaterial[]> {
    const db = await readDb();
    // 기존 자료에는 확장 항목이 없을 수 있으므로 조회할 때만 기본값을 채운다.
    return db.materials
      .filter((m) => m.projectId === projectId)
      .map(normalizeMaterial)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // 라이브러리 화면용: 모든 프로젝트의 자료를 최근 등록순으로.
  async listAllMaterials(): Promise<ResearchMaterial[]> {
    const db = await readDb();
    return db.materials
      .map(normalizeMaterial)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getMaterial(id: string): Promise<ResearchMaterial | undefined> {
    const db = await readDb();
    const material = db.materials.find((m) => m.id === id);
    return material ? normalizeMaterial(material) : undefined;
  }

  async createMaterial(
    projectId: string,
    input: NewResearchMaterialInput
  ): Promise<ResearchMaterial> {
    const db = await readDb();
    const material: ResearchMaterial = {
      id: randomUUID(),
      projectId,
      createdAt: new Date().toISOString(),
      ...buildMaterialFields(input),
    };
    db.materials.push(material);
    await writeDb(db);
    return material;
  }

  async updateMaterial(
    id: string,
    input: NewResearchMaterialInput
  ): Promise<ResearchMaterial | undefined> {
    const db = await readDb();
    const index = db.materials.findIndex((m) => m.id === id);
    if (index < 0) {
      return undefined;
    }
    // 같은 자리의 자료를 바꾼다(새 자료를 추가하지 않음). id·프로젝트·등록일은 유지.
    const material: ResearchMaterial = {
      ...db.materials[index],
      ...buildMaterialFields(input),
      updatedAt: new Date().toISOString(),
    };
    db.materials[index] = material;
    await writeDb(db);
    return material;
  }

  async deleteMaterial(
    id: string
  ): Promise<{ material: ResearchMaterial; trashFile: string } | undefined> {
    const db = await readDb();
    const material = db.materials.find((m) => m.id === id);
    if (!material) {
      return undefined;
    }
    const trashFile = await writeTrashFile("material", id, material);
    db.materials = db.materials.filter((m) => m.id !== id);
    await writeDb(db);
    return { material, trashFile };
  }

  async addProvisioningLogEntry(
    entry: NewProvisioningLogEntryInput
  ): Promise<ProvisioningLogEntry> {
    const db = await readDb();
    const logEntry: ProvisioningLogEntry = {
      id: randomUUID(),
      ...entry,
    };
    db.provisioningLog = [...(db.provisioningLog ?? []), logEntry];
    await writeDb(db);
    return logEntry;
  }

  async listProvisioningLog(): Promise<ProvisioningLogEntry[]> {
    const db = await readDb();
    return [...(db.provisioningLog ?? [])].sort((a, b) =>
      b.attemptedAt.localeCompare(a.attemptedAt)
    );
  }

  async listProvisioningLogForProject(
    projectId: string
  ): Promise<ProvisioningLogEntry[]> {
    const all = await this.listProvisioningLog();
    return all.filter((entry) => entry.projectId === projectId);
  }

  async getThesis(projectId: string): Promise<ThesisDocument | undefined> {
    const db = await readDb();
    return (db.theses ?? []).find((t) => t.projectId === projectId);
  }

  async saveThesis(input: ThesisDocumentInput): Promise<ThesisDocument> {
    const db = await readDb();
    const theses = db.theses ?? [];
    const thesis: ThesisDocument = {
      ...input,
      updatedAt: new Date().toISOString(),
    };

    const index = theses.findIndex((t) => t.projectId === input.projectId);
    if (index >= 0) {
      theses[index] = thesis;
    } else {
      theses.push(thesis);
    }

    db.theses = theses;
    await writeDb(db);
    return thesis;
  }
}
