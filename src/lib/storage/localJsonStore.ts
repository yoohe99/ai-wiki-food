import { randomUUID } from "crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "fs/promises";
import path from "path";
import { assertWritable, isReadOnlyDemo, ReadOnlyDemoError } from "@/lib/demoMode";
import type {
  AiAnalysis,
  AiAnalysisUpdate,
  DeletedProjectBundle,
  NewAiAnalysisInput,
  NewProvisioningLogEntryInput,
  NewResearchMaterialInput,
  NewResearchProjectInput,
  ProvisioningLogEntry,
  ResearchMaterial,
  ResearchProject,
  ThesisDocument,
  ThesisDocumentInput,
} from "@/lib/types";
import { BIBLIO_FIELDS, type BiblioField } from "@/lib/types";
import type { DataStore } from "@/lib/storage/types";
import {
  normalizeMaterial,
  parseMaterialLanguage,
  parseMaterialRelevance,
  parseMaterialStatus,
  parseMaterialType,
} from "@/lib/materials";
import {
  AI_ANALYSIS_SCHEMA_VERSION,
  cleanIdList,
  defaultAnalysisTitle,
  normalizeAnalysis,
} from "@/lib/ai/analysis/schema";

interface DbShape {
  projects: ResearchProject[];
  materials: ResearchMaterial[];
  // 기존 db.json에는 없던 필드. 읽을 때 없으면 빈 배열로 취급해 하위 호환을 유지한다.
  provisioningLog?: ProvisioningLogEntry[];
  // 역시 기존 db.json에는 없던 필드. 프로젝트당 1개씩, projectId로 식별한다.
  theses?: ThesisDocument[];
  // AI 분석 기록. 첫 분석을 저장할 때 생긴다. 읽을 때마다 normalizeAnalysis로 형태를 맞춘다.
  aiAnalyses?: unknown[];
}

const DB_DIR = path.join(process.cwd(), "data");
const DB_FILE = path.join(DB_DIR, "db.json");
// 삭제한 프로젝트·자료를 지우기 전에 JSON 파일로 남겨 두는 보관 폴더.
const TRASH_DIR = path.join(DB_DIR, "trash");
// 읽기 전용 시연판(Vercel)에서 읽는 원본 복사본. 원본(data/)과 폴더를 분리해 둔다.
const DEMO_DB_FILE = path.join(process.cwd(), "demo-data", "db.json");

function currentDbFile(): string {
  return isReadOnlyDemo() ? DEMO_DB_FILE : DB_FILE;
}

const EMPTY_DB: DbShape = {
  projects: [],
  materials: [],
  provisioningLog: [],
  theses: [],
};

async function readDb(): Promise<DbShape> {
  try {
    const raw = await readFile(currentDbFile(), "utf-8");
    const parsed = JSON.parse(raw) as DbShape;
    return {
      // 이 코드가 모르는 최상위 항목도 다음 저장 때 사라지지 않도록 그대로 둔다.
      ...parsed,
      projects: parsed.projects ?? [],
      materials: parsed.materials ?? [],
      provisioningLog: parsed.provisioningLog ?? [],
      theses: parsed.theses ?? [],
      // 없으면 그대로 두어(undefined), 분석 기록이 생기기 전에는 db.json에 항목을 추가하지 않는다.
      aiAnalyses: Array.isArray(parsed.aiAnalyses) ? parsed.aiAnalyses : undefined,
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
  assertWritable(); // 시연판이면 파일을 건드리기 전에 멈춘다
  // 직렬화를 먼저 해, 저장할 수 없는 값이면 파일을 건드리기 전에 실패한다.
  const json = JSON.stringify(db, null, 2);
  await mkdir(DB_DIR, { recursive: true });
  // 임시 파일에 다 쓴 뒤 교체해, 저장 도중 중단돼도 db.json이 반쯤 쓰인 상태로 남지 않게 한다.
  const tmpFile = `${DB_FILE}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmpFile, json, "utf-8");
    await rename(tmpFile, DB_FILE);
  } catch (err) {
    // 실패하면 임시 파일만 정리한다. 기존 db.json은 교체되지 않았으므로 그대로 남는다.
    await unlink(tmpFile).catch(() => undefined);
    throw err;
  }
}

/*
 * 쓰기 순서 보장(동시 저장 충돌 방지).
 * 저장·수정·삭제는 "db.json 전체 읽기 → 고치기 → 전체 쓰기"라서, 두 작업이 겹치면 늦게 쓴 쪽이
 * 먼저 쓴 쪽의 변경을 덮어써 기록이 사라진다. 그래서 쓰기 작업 전체(읽기부터 쓰기까지)를
 * 하나씩 차례로 실행한다. 읽기 전용 조회는 기다리지 않는다(파일 교체가 원자적이라 항상 완성된
 * 파일을 읽음). 같은 서버 프로세스 안에서 이 모듈이 여러 번 로드돼도 대기열을 공유하도록
 * globalThis에 둔다. 한 작업이 실패해도 대기열은 멈추지 않고 다음 작업을 이어서 실행한다.
 */
const WRITE_QUEUE_KEY = Symbol.for("ai-wiki.localJsonStore.writeQueue");
type WriteQueue = { tail: Promise<void> };

function writeQueue(): WriteQueue {
  const holder = globalThis as unknown as Record<symbol, WriteQueue | undefined>;
  holder[WRITE_QUEUE_KEY] ??= { tail: Promise.resolve() };
  return holder[WRITE_QUEUE_KEY];
}

function withWriteLock<T>(task: () => Promise<T>): Promise<T> {
  // 시연판에서는 저장·수정·삭제 작업을 시작하지 않는다.
  if (isReadOnlyDemo()) return Promise.reject(new ReadOnlyDemoError());
  const queue = writeQueue();
  const run = queue.tail.then(task);
  queue.tail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function writeTrashFile(
  kind: "project" | "material" | "analysis",
  id: string,
  payload: unknown
): Promise<string> {
  assertWritable();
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
    // 상세 서지정보: 입력에 있는 항목만 바꾼다. 이 항목을 모르는 호출(예전 코드)이 자료를 고쳐도
    // 기존 서지정보가 지워지지 않게 하기 위함이다. 새 자료는 EMPTY_BIBLIO로 빈 값을 먼저 채운다.
    ...(Object.fromEntries(
      BIBLIO_FIELDS.filter((field) => input[field] !== undefined).map((field) => [
        field,
        (input[field] ?? "").trim(),
      ])
    ) as Partial<Record<BiblioField, string>>),
  };
}

const EMPTY_BIBLIO = Object.fromEntries(BIBLIO_FIELDS.map((field) => [field, ""])) as Record<
  BiblioField,
  string
>;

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
    return withWriteLock(async () => {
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
    });
  }

  async updateProject(
    id: string,
    input: NewResearchProjectInput
  ): Promise<ResearchProject | undefined> {
    return withWriteLock(async () => {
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
    });
  }

  /**
   * 프로젝트와 연결된 자료·학위논문을 함께 삭제한다.
   * 지우기 전에 프로젝트·자료·논문·생성 이력 전체를 data/trash/에 보관 파일로 먼저 저장하고,
   * 보관에 실패하면 아무것도 지우지 않는다. 생성 이력은 기록이므로 db.json에도 그대로 둔다.
   */
  async deleteProject(
    id: string
  ): Promise<{ bundle: DeletedProjectBundle; trashFile: string } | undefined> {
    return withWriteLock(async () => {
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
    });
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
    return withWriteLock(async () => {
      const db = await readDb();
      const material: ResearchMaterial = {
        id: randomUUID(),
        projectId,
        createdAt: new Date().toISOString(),
        ...EMPTY_BIBLIO,
        ...buildMaterialFields(input),
      };
      db.materials.push(material);
      await writeDb(db);
      return material;
    });
  }

  /**
   * 자료 여러 건을 한 번에 등록한다(CSV 일괄 등록). 읽기 한 번·쓰기 한 번으로 처리하므로
   * 중간에 실패하면 한 건도 저장되지 않는다(db.json은 기존 상태 그대로). 등록일은 입력 순서대로
   * 1ms씩 차이를 두어 목록 정렬이 흔들리지 않게 한다.
   */
  async createMaterials(
    projectId: string,
    inputs: NewResearchMaterialInput[]
  ): Promise<ResearchMaterial[]> {
    return withWriteLock(async () => {
      const db = await readDb();
      const base = Date.now();
      const created: ResearchMaterial[] = inputs.map((input, index) => ({
        id: randomUUID(),
        projectId,
        createdAt: new Date(base + index).toISOString(),
        ...EMPTY_BIBLIO,
        ...buildMaterialFields(input),
      }));
      db.materials.push(...created);
      await writeDb(db);
      return created;
    });
  }

  async updateMaterial(
    id: string,
    input: NewResearchMaterialInput
  ): Promise<ResearchMaterial | undefined> {
    return withWriteLock(async () => {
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
    });
  }

  async deleteMaterial(
    id: string
  ): Promise<{ material: ResearchMaterial; trashFile: string } | undefined> {
    return withWriteLock(async () => {
      const db = await readDb();
      const material = db.materials.find((m) => m.id === id);
      if (!material) {
        return undefined;
      }
      const trashFile = await writeTrashFile("material", id, material);
      db.materials = db.materials.filter((m) => m.id !== id);
      await writeDb(db);
      return { material, trashFile };
    });
  }

  async addProvisioningLogEntry(
    entry: NewProvisioningLogEntryInput
  ): Promise<ProvisioningLogEntry> {
    return withWriteLock(async () => {
      const db = await readDb();
      const logEntry: ProvisioningLogEntry = {
        id: randomUUID(),
        ...entry,
      };
      db.provisioningLog = [...(db.provisioningLog ?? []), logEntry];
      await writeDb(db);
      return logEntry;
    });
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

  // ── AI 분석 기록 ──────────────────────────────────────────────

  async listAiAnalyses(): Promise<AiAnalysis[]> {
    const db = await readDb();
    return (db.aiAnalyses ?? [])
      .map(normalizeAnalysis)
      .filter((a): a is AiAnalysis => a !== null)
      .sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)
      );
  }

  async getAiAnalysis(id: string): Promise<AiAnalysis | undefined> {
    const all = await this.listAiAnalyses();
    return all.find((a) => a.id === id);
  }

  async createAiAnalysis(input: NewAiAnalysisInput): Promise<AiAnalysis> {
    return withWriteLock(async () => {
      const db = await readDb();
      const now = new Date().toISOString();
      const analysis: AiAnalysis = {
        id: randomUUID(),
        schemaVersion: AI_ANALYSIS_SCHEMA_VERSION,
        kind: input.kind,
        title: input.title?.trim() || defaultAnalysisTitle(input.kind, now),
        request: input.request.trim(),
        projectId: input.projectId?.trim() || null,
        materialIds: cleanIdList(input.materialIds),
        status: input.status ?? (input.result ? "completed" : "pending"),
        result: input.result ?? null,
        evidence: input.evidence ?? [],
        excludedMaterialIds: cleanIdList(input.excludedMaterialIds),
        ...(input.errorMessage !== undefined && { errorMessage: input.errorMessage }),
        ...(input.model !== undefined && { model: input.model }),
        createdAt: now,
        updatedAt: now,
      };
      db.aiAnalyses = [...(db.aiAnalyses ?? []), analysis];
      await writeDb(db);
      return analysis;
    });
  }

  async updateAiAnalysis(
    id: string,
    patch: AiAnalysisUpdate
  ): Promise<AiAnalysis | undefined> {
    return withWriteLock(async () => {
      const db = await readDb();
      const list = db.aiAnalyses ?? [];
      const index = list.findIndex((raw) => normalizeAnalysis(raw)?.id === id);
      if (index < 0) {
        return undefined;
      }
      const current = normalizeAnalysis(list[index]) as AiAnalysis;
      // 값이 undefined인 항목은 "바꾸지 않음"으로 본다. id·종류·생성일은 바꿀 수 없다.
      const changes = Object.fromEntries(
        Object.entries(patch).filter(([, value]) => value !== undefined)
      ) as AiAnalysisUpdate;
      const updated: AiAnalysis = {
        ...current,
        ...changes,
        ...(changes.title !== undefined && {
          title: changes.title.trim() || current.title,
        }),
        ...(changes.excludedMaterialIds !== undefined && {
          excludedMaterialIds: cleanIdList(changes.excludedMaterialIds),
        }),
        id: current.id,
        kind: current.kind,
        schemaVersion: AI_ANALYSIS_SCHEMA_VERSION,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      };
      list[index] = updated;
      db.aiAnalyses = list;
      await writeDb(db);
      return updated;
    });
  }

  /** 분석 기록을 지우기 전에 data/trash/에 보관 파일로 남긴다. */
  async deleteAiAnalysis(
    id: string
  ): Promise<{ analysis: AiAnalysis; trashFile: string } | undefined> {
    return withWriteLock(async () => {
      const db = await readDb();
      const list = db.aiAnalyses ?? [];
      const index = list.findIndex((raw) => normalizeAnalysis(raw)?.id === id);
      if (index < 0) {
        return undefined;
      }
      const analysis = normalizeAnalysis(list[index]) as AiAnalysis;
      const trashFile = await writeTrashFile("analysis", id, list[index]);
      db.aiAnalyses = list.filter((_, i) => i !== index);
      await writeDb(db);
      return { analysis, trashFile };
    });
  }

  async getThesis(projectId: string): Promise<ThesisDocument | undefined> {
    const db = await readDb();
    return (db.theses ?? []).find((t) => t.projectId === projectId);
  }

  async saveThesis(input: ThesisDocumentInput): Promise<ThesisDocument> {
    return withWriteLock(async () => {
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
    });
  }
}
