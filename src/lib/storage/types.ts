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

  listMaterials(projectId: string): Promise<ResearchMaterial[]>;
  createMaterial(
    projectId: string,
    input: NewResearchMaterialInput
  ): Promise<ResearchMaterial>;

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
}
