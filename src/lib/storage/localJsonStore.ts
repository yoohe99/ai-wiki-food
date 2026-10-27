import { randomUUID } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import type {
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
  } catch {
    return structuredClone(EMPTY_DB);
  }
}

async function writeDb(db: DbShape): Promise<void> {
  await mkdir(DB_DIR, { recursive: true });
  await writeFile(DB_FILE, JSON.stringify(db, null, 2), "utf-8");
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

  async listMaterials(projectId: string): Promise<ResearchMaterial[]> {
    const db = await readDb();
    return db.materials
      .filter((m) => m.projectId === projectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createMaterial(
    projectId: string,
    input: NewResearchMaterialInput
  ): Promise<ResearchMaterial> {
    const db = await readDb();
    const material: ResearchMaterial = {
      id: randomUUID(),
      projectId,
      title: input.title.trim(),
      authors: input.authors.trim(),
      year: input.year.trim(),
      keywords: input.keywords.trim(),
      abstract: input.abstract.trim(),
      memo: input.memo.trim(),
      createdAt: new Date().toISOString(),
    };
    db.materials.push(material);
    await writeDb(db);
    return material;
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
