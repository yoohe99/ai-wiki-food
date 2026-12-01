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

/**
 * 데이터 저장 방식을 추상화한 인터페이스.
 * 지금은 로컬 JSON 파일(LocalJsonStore)로 구현하지만,
 * 추후 구글 드라이브나 옵시디언 연동 등으로 쉽게 교체할 수 있도록
 * 모든 데이터 접근은 이 인터페이스를 통해서만 이루어진다.
 */
export interface DataStore {
  listProjects(): Promise<ResearchProject[]>;
  getProject(id: string): Promise<ResearchProject | undefined>;
  createProject(input: NewResearchProjectInput): Promise<ResearchProject>;
  // 없는 id면 undefined.
  updateProject(
    id: string,
    input: NewResearchProjectInput
  ): Promise<ResearchProject | undefined>;
  // 연결된 자료·학위논문도 함께 삭제하되, 먼저 보관 파일(trashFile)로 남긴다.
  deleteProject(
    id: string
  ): Promise<{ bundle: DeletedProjectBundle; trashFile: string } | undefined>;

  listMaterials(projectId: string): Promise<ResearchMaterial[]>;
  listAllMaterials(): Promise<ResearchMaterial[]>;
  getMaterial(id: string): Promise<ResearchMaterial | undefined>;
  createMaterial(
    projectId: string,
    input: NewResearchMaterialInput
  ): Promise<ResearchMaterial>;
  // 여러 건을 한 번에 등록(전부 저장되거나 하나도 저장되지 않음)
  createMaterials(
    projectId: string,
    inputs: NewResearchMaterialInput[]
  ): Promise<ResearchMaterial[]>;
  updateMaterial(
    id: string,
    input: NewResearchMaterialInput
  ): Promise<ResearchMaterial | undefined>;
  // 삭제 전에 보관 파일(trashFile)로 남긴다.
  deleteMaterial(
    id: string
  ): Promise<{ material: ResearchMaterial; trashFile: string } | undefined>;

  // 프로젝트 생성 시 Google Drive/옵시디언 폴더 자동 생성 이력.
  addProvisioningLogEntry(
    entry: NewProvisioningLogEntryInput
  ): Promise<ProvisioningLogEntry>;
  listProvisioningLog(): Promise<ProvisioningLogEntry[]>;
  listProvisioningLogForProject(
    projectId: string
  ): Promise<ProvisioningLogEntry[]>;

  // 학위논문 작성 기능. 프로젝트당 논문 1개(없으면 undefined).
  getThesis(projectId: string): Promise<ThesisDocument | undefined>;
  saveThesis(input: ThesisDocumentInput): Promise<ThesisDocument>;

  // AI 분석 기록. 목록은 최근 생성순. 없는 id면 undefined.
  listAiAnalyses(): Promise<AiAnalysis[]>;
  getAiAnalysis(id: string): Promise<AiAnalysis | undefined>;
  createAiAnalysis(input: NewAiAnalysisInput): Promise<AiAnalysis>;
  updateAiAnalysis(
    id: string,
    patch: AiAnalysisUpdate
  ): Promise<AiAnalysis | undefined>;
  // 삭제 전에 보관 파일(trashFile)로 남긴다.
  deleteAiAnalysis(
    id: string
  ): Promise<{ analysis: AiAnalysis; trashFile: string } | undefined>;
}
