// Supabase DB 기반 저장소(STORAGE_BACKEND=supabase + AUTH_MODE=supabase 일 때만 사용).
// - 요청마다 로그인 사용자 세션으로 연결하므로 모든 조회·쓰기에 DB의 RLS가 적용된다(Service Role Key 사용 안 함).
// - 레코드 전체는 각 테이블의 data(jsonb) 칸에 기존 JSON 형태 그대로 들어 있다. 정렬·기본값 채우기·새 레코드 만들기는
//   LocalJsonStore와 같은 규칙을 쓴다(src/lib/storage/records.ts). 같은 화면이 두 저장소에서 같은 결과를 보이도록.
// - 논문·AI 분석은 "본인 것"만 조회·저장·삭제한다. 관리자는 RLS상 모든 사용자 것을 볼 수 있으므로 소유자 조건을 직접 건다.
// - 공용 프로젝트·자료·생성 이력의 쓰기는 DB의 RLS가 관리자만 허용한다(앱의 DAL도 먼저 확인).
// - 삭제는 DB 트리거가 deleted_records에 자동 보관한다(0004). 프로젝트 삭제는 admin_delete_project 한 번으로 처리.
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeAnalysis } from "@/lib/ai/analysis/schema";
import { normalizeMaterial } from "@/lib/materials";
import {
  newAiAnalysis,
  newMaterial,
  newMaterials,
  newProject,
  newProvisioningLogEntry,
  savedThesis,
  updatedAiAnalysis,
  updatedMaterial,
  updatedProject,
} from "@/lib/storage/records";
import type { DataStore } from "@/lib/storage/types";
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

/** 삭제 보관 위치(로컬 JSON 모드의 data/trash/ 파일 대신 DB의 삭제 보관 테이블). */
export const SUPABASE_TRASH = "supabase:deleted_records";

/** 저장·수정·삭제 실패. 사용자에게 보여 줄 문구만 담고 DB 내부 오류 원문은 담지 않는다. */
export class StoreWriteError extends Error {
  readonly code: string;
  constructor(code: string | undefined, message?: string) {
    super(message ?? storeWriteMessage(code));
    this.name = "StoreWriteError";
    this.code = code ?? "unknown";
  }
}

export function storeWriteMessage(code: string | undefined): string {
  switch (code) {
    case "login":
      return "로그인이 필요합니다. 다시 로그인해 주세요.";
    case "42501":
      return "이 기록을 저장·수정·삭제할 권한이 없습니다.";
    case "54000":
      return "기록 크기 또는 개수가 한도를 넘었습니다(AI 분석은 1인 100건·1건 128KB, 논문 512KB, 자료 64KB).";
    case "53100":
      return "DB 저장 공간이 운영 기준(300MB)에 도달해 새 기록 저장이 제한되었습니다. 관리자에게 문의하세요.";
    case "23505":
      return "같은 ID의 기록이 이미 있습니다.";
    case "23503":
      return "연결된 기록이 있어 처리할 수 없습니다.";
    case "23514":
      return "입력 값이 DB 형식 조건(길이 등)을 통과하지 못했습니다.";
    default:
      return "저장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.";
  }
}

/** 화면에 보여 줄 수 있는 저장 실패 문구(저장소 쓰기 실패가 아니면 null). */
export function storeErrorMessage(err: unknown): string | null {
  return err instanceof StoreWriteError ? err.message : null;
}

/** DB 오류를 사용자에게 보여 줄 문구로 바꾼다(원래 오류의 내부 정보·값은 노출하지 않음). */
export class StoreReadError extends Error {
  readonly code: string;
  constructor(what: string, code: string | undefined) {
    super(`${what}을(를) 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.`);
    this.name = "StoreReadError";
    this.code = code ?? "unknown";
  }
}

/** 요청마다 새 연결을 돌려주는 함수(서버: 요청 쿠키의 로그인 세션 사용). 시험에서는 가짜를 넣는다. */
export type SupabaseClientFactory = () => Promise<SupabaseClient>;
/** 현재 로그인 사용자 id(없으면 null). DAL의 getCurrentUser와 같은 기준. */
export type CurrentUserIdResolver = () => Promise<string | null>;

interface DataRow<T> {
  data: T;
}

const byCreatedAtDesc = (a: { createdAt: string }, b: { createdAt: string }) =>
  b.createdAt.localeCompare(a.createdAt);

export class SupabaseStore implements DataStore {
  private readonly getClient: SupabaseClientFactory;
  private readonly getUserId: CurrentUserIdResolver;

  constructor(getClient: SupabaseClientFactory, getUserId: CurrentUserIdResolver) {
    this.getClient = getClient;
    this.getUserId = getUserId;
  }

  // ── 공통 조회 도우미 ─────────────────────────────────────
  private async selectData<T>(
    what: string,
    build: (client: SupabaseClient) => PromiseLike<{ data: DataRow<T>[] | null; error: { code?: string } | null }>
  ): Promise<T[]> {
    const client = await this.getClient();
    const { data, error } = await build(client);
    if (error) throw new StoreReadError(what, error.code);
    return (data ?? []).map((row) => row.data).filter((v): v is T => v !== null && v !== undefined);
  }

  private async selectOne<T>(
    what: string,
    build: (client: SupabaseClient) => PromiseLike<{ data: DataRow<T> | null; error: { code?: string } | null }>
  ): Promise<T | undefined> {
    const client = await this.getClient();
    const { data, error } = await build(client);
    if (error) throw new StoreReadError(what, error.code);
    return data?.data ?? undefined;
  }

  // ── 프로젝트(공용: 로그인한 모두 읽기) ─────────────────────
  async listProjects(): Promise<ResearchProject[]> {
    const rows = await this.selectData<ResearchProject>("프로젝트 목록", (c) =>
      c.from("projects").select("data")
    );
    return rows.sort(byCreatedAtDesc);
  }

  async getProject(id: string): Promise<ResearchProject | undefined> {
    return this.selectOne<ResearchProject>("프로젝트", (c) =>
      c.from("projects").select("data").eq("id", id).maybeSingle()
    );
  }

  // ── 연구 자료(공용: 로그인한 모두 읽기) ────────────────────
  async listMaterials(projectId: string): Promise<ResearchMaterial[]> {
    const rows = await this.selectData<ResearchMaterial>("연구 자료 목록", (c) =>
      c.from("materials").select("data").eq("project_id", projectId)
    );
    return rows.map(normalizeMaterial).sort(byCreatedAtDesc);
  }

  async listAllMaterials(): Promise<ResearchMaterial[]> {
    const rows = await this.selectData<ResearchMaterial>("연구 자료 목록", (c) =>
      c.from("materials").select("data")
    );
    return rows.map(normalizeMaterial).sort(byCreatedAtDesc);
  }

  async getMaterial(id: string): Promise<ResearchMaterial | undefined> {
    const material = await this.selectOne<ResearchMaterial>("연구 자료", (c) =>
      c.from("materials").select("data").eq("id", id).maybeSingle()
    );
    return material ? normalizeMaterial(material) : undefined;
  }

  // ── 생성 이력(관리자만: 일반 사용자는 RLS로 빈 목록) ──────
  async listProvisioningLog(): Promise<ProvisioningLogEntry[]> {
    const rows = await this.selectData<ProvisioningLogEntry>("생성 이력", (c) =>
      c.from("provisioning_log").select("data")
    );
    return rows.sort((a, b) => b.attemptedAt.localeCompare(a.attemptedAt));
  }

  async listProvisioningLogForProject(projectId: string): Promise<ProvisioningLogEntry[]> {
    const rows = await this.selectData<ProvisioningLogEntry>("생성 이력", (c) =>
      c.from("provisioning_log").select("data").eq("project_id", projectId)
    );
    return rows.sort((a, b) => b.attemptedAt.localeCompare(a.attemptedAt));
  }

  // ── 논문(개인: 본인 것만) ─────────────────────────────────
  async getThesis(projectId: string): Promise<ThesisDocument | undefined> {
    const userId = await this.getUserId();
    if (!userId) return undefined;
    return this.selectOne<ThesisDocument>("논문", (c) =>
      c.from("theses").select("data").eq("owner_id", userId).eq("project_id", projectId).maybeSingle()
    );
  }

  // ── AI 분석 기록(개인: 본인 것만) ─────────────────────────
  async listAiAnalyses(): Promise<AiAnalysis[]> {
    const userId = await this.getUserId();
    if (!userId) return [];
    const rows = await this.selectData<unknown>("AI 분석 기록", (c) =>
      c.from("ai_analyses").select("data").eq("owner_id", userId)
    );
    return rows
      .map(normalizeAnalysis)
      .filter((a): a is AiAnalysis => a !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  }

  async getAiAnalysis(id: string): Promise<AiAnalysis | undefined> {
    const userId = await this.getUserId();
    if (!userId) return undefined;
    const raw = await this.selectOne<unknown>("AI 분석 기록", (c) =>
      c.from("ai_analyses").select("data").eq("owner_id", userId).eq("id", id).maybeSingle()
    );
    return raw === undefined ? undefined : (normalizeAnalysis(raw) ?? undefined);
  }

  // ── 쓰기 공통 ─────────────────────────────────────────────
  private async requireUserId(): Promise<string> {
    const userId = await this.getUserId();
    if (!userId) throw new StoreWriteError("login");
    return userId;
  }

  private static check(error: { code?: string } | null): void {
    if (error) throw new StoreWriteError(error.code);
  }

  /** 수정·삭제 결과 행이 없으면(RLS가 막았거나 그 사이에 지워짐) 권한 오류로 본다. */
  private static checkAffected(result: { data: unknown[] | null; error: { code?: string } | null }): void {
    SupabaseStore.check(result.error);
    if (!result.data || result.data.length === 0) throw new StoreWriteError("42501");
  }

  private async rawMaterial(id: string): Promise<ResearchMaterial | undefined> {
    return this.selectOne<ResearchMaterial>("연구 자료", (c) =>
      c.from("materials").select("data").eq("id", id).maybeSingle()
    );
  }

  private async rawOwnAnalysis(userId: string, id: string): Promise<unknown> {
    return this.selectOne<unknown>("AI 분석 기록", (c) =>
      c.from("ai_analyses").select("data").eq("owner_id", userId).eq("id", id).maybeSingle()
    );
  }

  // ── 프로젝트(관리자만: RLS) ───────────────────────────────
  async createProject(input: NewResearchProjectInput): Promise<ResearchProject> {
    const userId = await this.requireUserId();
    const project = newProject(input);
    const client = await this.getClient();
    const { error } = await client
      .from("projects")
      .insert({ id: project.id, data: project, created_by: userId, created_at: project.createdAt, updated_at: project.createdAt });
    SupabaseStore.check(error);
    return project;
  }

  async updateProject(id: string, input: NewResearchProjectInput): Promise<ResearchProject | undefined> {
    await this.requireUserId();
    const current = await this.getProject(id);
    if (!current) return undefined;
    const project = updatedProject(current, input);
    const client = await this.getClient();
    SupabaseStore.checkAffected(await client.from("projects").update({ data: project }).eq("id", id).select("id"));
    return project;
  }

  /**
   * 프로젝트 삭제: 자료·생성 이력·프로젝트를 DB 함수 하나(admin_delete_project)로 한 번에 지운다.
   * 지워지는 행은 DB 트리거가 deleted_records에 보관한다. 사용자 논문이 남아 있으면 DB가 거부한다(23503).
   */
  async deleteProject(id: string): Promise<{ bundle: DeletedProjectBundle; trashFile: string } | undefined> {
    await this.requireUserId();
    const project = await this.getProject(id);
    if (!project) return undefined;
    const bundle: DeletedProjectBundle = {
      project,
      materials: await this.selectData<ResearchMaterial>("연구 자료 목록", (c) =>
        c.from("materials").select("data").eq("project_id", id)
      ),
      thesis: await this.getThesis(id),
      provisioningLog: await this.listProvisioningLogForProject(id),
    };
    const client = await this.getClient();
    const { data, error } = await client.rpc("admin_delete_project", { p_project_id: id });
    if (error?.code === "23503") {
      throw new StoreWriteError("23503", "이 프로젝트에 사용자 논문이 있어 삭제할 수 없습니다. 논문을 먼저 정리하세요.");
    }
    SupabaseStore.check(error);
    if (data === null || data === undefined) return undefined; // 그 사이에 이미 지워짐
    return { bundle, trashFile: SUPABASE_TRASH };
  }

  // ── 연구 자료(관리자만: RLS) ──────────────────────────────
  async createMaterial(projectId: string, input: NewResearchMaterialInput): Promise<ResearchMaterial> {
    return (await this.insertMaterials(projectId, [newMaterial(projectId, input)]))[0];
  }

  /** 여러 건을 요청 한 번으로 넣는다(DB에서 전부 저장되거나 하나도 저장되지 않음). */
  async createMaterials(projectId: string, inputs: NewResearchMaterialInput[]): Promise<ResearchMaterial[]> {
    if (inputs.length === 0) return [];
    return this.insertMaterials(projectId, newMaterials(projectId, inputs));
  }

  private async insertMaterials(projectId: string, materials: ResearchMaterial[]): Promise<ResearchMaterial[]> {
    const userId = await this.requireUserId();
    const client = await this.getClient();
    const { error } = await client.from("materials").insert(
      materials.map((m) => ({
        id: m.id,
        project_id: projectId || null,
        data: m,
        created_by: userId,
        created_at: m.createdAt,
        updated_at: m.createdAt,
      }))
    );
    SupabaseStore.check(error);
    return materials;
  }

  async updateMaterial(id: string, input: NewResearchMaterialInput): Promise<ResearchMaterial | undefined> {
    await this.requireUserId();
    const current = await this.rawMaterial(id);
    if (!current) return undefined;
    const material = updatedMaterial(current, input);
    const client = await this.getClient();
    SupabaseStore.checkAffected(await client.from("materials").update({ data: material }).eq("id", id).select("id"));
    return material;
  }

  async deleteMaterial(id: string): Promise<{ material: ResearchMaterial; trashFile: string } | undefined> {
    await this.requireUserId();
    const material = await this.rawMaterial(id);
    if (!material) return undefined;
    const client = await this.getClient();
    SupabaseStore.checkAffected(await client.from("materials").delete().eq("id", id).select("id"));
    return { material, trashFile: SUPABASE_TRASH };
  }

  // ── 생성 이력(관리자만: RLS) ──────────────────────────────
  async addProvisioningLogEntry(entry: NewProvisioningLogEntryInput): Promise<ProvisioningLogEntry> {
    await this.requireUserId();
    const logEntry = newProvisioningLogEntry(entry);
    const client = await this.getClient();
    const { error } = await client.from("provisioning_log").insert({
      id: logEntry.id,
      project_id: logEntry.projectId || null,
      data: logEntry,
      attempted_at: logEntry.attemptedAt,
    });
    SupabaseStore.check(error);
    return logEntry;
  }

  // ── 논문(본인 것만: 사용자 + 프로젝트마다 1편) ─────────────
  async saveThesis(input: ThesisDocumentInput): Promise<ThesisDocument> {
    const userId = await this.requireUserId();
    const thesis = savedThesis(input);
    const client = await this.getClient();
    const update = () =>
      client.from("theses").update({ data: thesis }).eq("owner_id", userId).eq("project_id", input.projectId).select("id");
    let result = await update();
    SupabaseStore.check(result.error);
    if (result.data && result.data.length > 0) return thesis;
    const { error } = await client.from("theses").insert({ owner_id: userId, project_id: input.projectId, data: thesis });
    if (error?.code === "23505") {
      // 같은 순간 다른 요청이 먼저 만들었으면 그 논문을 고친다.
      result = await update();
      SupabaseStore.checkAffected(result);
      return thesis;
    }
    SupabaseStore.check(error);
    return thesis;
  }

  // ── AI 분석 기록(본인 것만) ───────────────────────────────
  async createAiAnalysis(input: NewAiAnalysisInput): Promise<AiAnalysis> {
    const userId = await this.requireUserId();
    const analysis = newAiAnalysis(input);
    const client = await this.getClient();
    const { error } = await client.from("ai_analyses").insert({
      id: analysis.id,
      owner_id: userId,
      project_id: analysis.projectId,
      kind: analysis.kind,
      status: analysis.status,
      data: analysis,
      created_at: analysis.createdAt,
      updated_at: analysis.updatedAt,
    });
    SupabaseStore.check(error);
    return analysis;
  }

  async updateAiAnalysis(id: string, patch: AiAnalysisUpdate): Promise<AiAnalysis | undefined> {
    const userId = await this.requireUserId();
    const raw = await this.rawOwnAnalysis(userId, id);
    const current = raw === undefined ? null : normalizeAnalysis(raw);
    if (!current) return undefined;
    const analysis = updatedAiAnalysis(current, patch);
    const client = await this.getClient();
    SupabaseStore.checkAffected(
      await client
        .from("ai_analyses")
        .update({ data: analysis, status: analysis.status })
        .eq("owner_id", userId)
        .eq("id", id)
        .select("id")
    );
    return analysis;
  }

  async deleteAiAnalysis(id: string): Promise<{ analysis: AiAnalysis; trashFile: string } | undefined> {
    const userId = await this.requireUserId();
    const raw = await this.rawOwnAnalysis(userId, id);
    const analysis = raw === undefined ? null : normalizeAnalysis(raw);
    if (!analysis) return undefined;
    const client = await this.getClient();
    SupabaseStore.checkAffected(
      await client.from("ai_analyses").delete().eq("owner_id", userId).eq("id", id).select("id")
    );
    return { analysis, trashFile: SUPABASE_TRASH };
  }
}
