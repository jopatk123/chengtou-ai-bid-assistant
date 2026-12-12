import type {
  CopyStyleTemplateResult,
  DeleteStyleTemplateResult,
  ImportStyleTemplateResult,
  PreviewStyleTemplateResult,
  SaveStyleTemplateRequest,
  SaveStyleTemplateResult,
  StyleTemplate,
} from "./style-template";
import type {
  AddProjectKnowledgeResult,
  DeleteKnowledgeResult,
  ImportKnowledgeRequest,
  ImportKnowledgeResult,
  KnowledgeDetail,
  KnowledgeDocument,
  KnowledgeSearchHit,
  KnowledgeUsage,
  ProjectKnowledgeReference,
  RemoveProjectKnowledgeResult,
  SearchKnowledgeRequest,
} from "./knowledge";

/** 资料库敏感字段只回传脱敏值（FR-LIB-10）：界面与技术写作都不接触原值。 */
export interface LibrarySensitive {
  masked: string;
}

/** 企业基本信息（FR-LIB-01）；敏感字段只给脱敏值。 */
export interface LibraryCompanyProfile {
  name: string;
  creditCode: LibrarySensitive | null;
  legalRepresentative: string | null;
  address: string | null;
  contactPerson: string | null;
  phone: LibrarySensitive | null;
  email: LibrarySensitive | null;
  bank: LibrarySensitive | null;
  bankAccount: LibrarySensitive | null;
  updatedAt: string;
}

/**
 * 保存企业基本信息。敏感字段三态：省略表示保留原值，`null` 表示清除，字符串表示替换；
 * 空字符串不合法，避免把「没有改动」误当成「清除」。
 */
export interface SaveLibraryProfileRequest {
  name: string;
  legalRepresentative: string | null;
  address: string | null;
  contactPerson: string | null;
  creditCode?: string | null;
  phone?: string | null;
  email?: string | null;
  bank?: string | null;
  bankAccount?: string | null;
}

export type SaveLibraryProfileResult =
  | { status: "saved"; profile: LibraryCompanyProfile }
  | {
      status: "invalid";
      reason:
        "malformed" | "name_required" | "field_too_long" | "empty_sensitive";
    };

/** 证件与证书图片分类（FR-LIB-05）。 */
export const LIBRARY_ASSET_KINDS = [
  "资质证书",
  "体系认证",
  "人员证书",
  "人员照片",
  "业绩证明",
] as const;

export type LibraryAssetKind = (typeof LIBRARY_ASSET_KINDS)[number];

/** 资料库图片条目；`references` 是引用它的资信条目数。 */
export interface LibraryAsset {
  id: string;
  name: string;
  kind: LibraryAssetKind;
  tags: string[];
  sizeBytes: number;
  /** 被资信条目引用的次数；大于 0 时不能直接删除（FR-LIB-05）。 */
  references: number;
  createdAt: string;
}

export interface AddLibraryAssetRequest {
  kind: string;
  tags: string[];
}

/** 文件由主进程弹出选择框给出；内容哈希相同的文件只保留一份。 */
export type AddLibraryAssetsResult =
  | { status: "cancelled" }
  | { status: "imported"; assets: LibraryAsset[]; duplicates: number }
  | {
      status: "invalid";
      reason: "malformed" | "kind_invalid" | "unsupported_file" | "too_large";
    };

export type DeleteLibraryAssetResult =
  | { status: "deleted" }
  | { status: "referenced"; references: number }
  | { status: "not_found" };

/** 资信条目的通用删除结果；删除条目不会删除它引用的图片。 */
export type DeleteLibraryEntryResult =
  { status: "deleted" } | { status: "not_found" };

/** 资质证书（FR-LIB-02）。 */
export interface LibraryCertificate {
  id: string;
  name: string;
  number: string | null;
  issuer: string | null;
  validFrom: string | null;
  validUntil: string | null;
  category: string | null;
  imageAssetIds: string[];
  notes: string | null;
  updatedAt: string;
}

/** 省略 `id` 表示新增，填写则按该 ID 覆盖。 */
export interface SaveLibraryCertificateRequest {
  id?: string;
  name: string;
  number: string | null;
  issuer: string | null;
  validFrom: string | null;
  validUntil: string | null;
  category: string | null;
  imageAssetIds: string[];
  notes: string | null;
}

export type SaveLibraryCertificateResult =
  | { status: "saved"; certificate: LibraryCertificate }
  /** 填写了 `id` 但条目已不存在。 */
  | { status: "not_found" }
  | {
      status: "invalid";
      reason:
        | "malformed"
        | "name_required"
        | "field_too_long"
        | "date_invalid"
        | "list_invalid"
        | "unknown_asset";
    };

/** 员工（FR-LIB-03）；证件号与联系方式只回传脱敏值。 */
export interface LibraryEmployee {
  id: string;
  name: string;
  role: string | null;
  title: string | null;
  education: string | null;
  major: string | null;
  yearsExperience: number | null;
  idCardNo: LibrarySensitive | null;
  phone: LibrarySensitive | null;
  email: LibrarySensitive | null;
  certificates: string[];
  photoAssetId: string | null;
  bio: string | null;
  updatedAt: string;
}

/**
 * 保存员工。敏感字段三态同企业信息：省略保留原值，`null` 清除，非空字符串替换。
 * 省略 `id` 表示新增，填写则按该 ID 覆盖。
 */
export interface SaveLibraryEmployeeRequest {
  id?: string;
  name: string;
  role: string | null;
  title: string | null;
  education: string | null;
  major: string | null;
  yearsExperience: number | null;
  idCardNo?: string | null;
  phone?: string | null;
  email?: string | null;
  certificates: string[];
  photoAssetId: string | null;
  bio: string | null;
}

export type SaveLibraryEmployeeResult =
  | { status: "saved"; employee: LibraryEmployee }
  /** 填写了 `id` 但条目已不存在。 */
  | { status: "not_found" }
  | {
      status: "invalid";
      reason:
        | "malformed"
        | "name_required"
        | "field_too_long"
        | "empty_sensitive"
        | "number_invalid"
        | "list_invalid"
        | "unknown_asset";
    };

/** 业绩（FR-LIB-04）；金额单位为万元，完工时间按年月记录。 */
export interface LibraryPerformance {
  id: string;
  projectName: string;
  clientName: string | null;
  amountWan: number | null;
  /** 完工年月 `YYYY-MM`。 */
  completedAt: string | null;
  role: string | null;
  proofAssetIds: string[];
  description: string | null;
  updatedAt: string;
}

/** 省略 `id` 表示新增，填写则按该 ID 覆盖。 */
export interface SaveLibraryPerformanceRequest {
  id?: string;
  projectName: string;
  clientName: string | null;
  amountWan: number | null;
  completedAt: string | null;
  role: string | null;
  proofAssetIds: string[];
  description: string | null;
}

export type SaveLibraryPerformanceResult =
  | { status: "saved"; performance: LibraryPerformance }
  /** 填写了 `id` 但条目已不存在。 */
  | { status: "not_found" }
  | {
      status: "invalid";
      reason:
        | "malformed"
        | "name_required"
        | "field_too_long"
        | "number_invalid"
        | "date_invalid"
        | "list_invalid"
        | "unknown_asset";
    };

export interface LibraryBridge {
  getProfile(): Promise<LibraryCompanyProfile | null>;
  saveProfile(
    request: SaveLibraryProfileRequest,
  ): Promise<SaveLibraryProfileResult>;
  listCertificates(): Promise<LibraryCertificate[]>;
  saveCertificate(
    request: SaveLibraryCertificateRequest,
  ): Promise<SaveLibraryCertificateResult>;
  deleteCertificate(certificateId: string): Promise<DeleteLibraryEntryResult>;
  listEmployees(): Promise<LibraryEmployee[]>;
  saveEmployee(
    request: SaveLibraryEmployeeRequest,
  ): Promise<SaveLibraryEmployeeResult>;
  deleteEmployee(employeeId: string): Promise<DeleteLibraryEntryResult>;
  listPerformances(): Promise<LibraryPerformance[]>;
  savePerformance(
    request: SaveLibraryPerformanceRequest,
  ): Promise<SaveLibraryPerformanceResult>;
  deletePerformance(performanceId: string): Promise<DeleteLibraryEntryResult>;
  listAssets(): Promise<LibraryAsset[]>;
  addAssets(request: AddLibraryAssetRequest): Promise<AddLibraryAssetsResult>;
  deleteAsset(assetId: string): Promise<DeleteLibraryAssetResult>;
  openAsset(assetId: string): Promise<void>;
  listKnowledge(): Promise<KnowledgeDocument[]>;
  searchKnowledge(
    request: SearchKnowledgeRequest,
  ): Promise<KnowledgeSearchHit[]>;
  getKnowledge(documentId: string): Promise<KnowledgeDetail | null>;
  importKnowledge(
    request: ImportKnowledgeRequest,
  ): Promise<ImportKnowledgeResult>;
  knowledgeUsage(documentId: string): Promise<KnowledgeUsage>;
  deleteKnowledge(documentId: string): Promise<DeleteKnowledgeResult>;
  openKnowledge(documentId: string): Promise<void>;
  listProjectKnowledge(projectId: string): Promise<ProjectKnowledgeReference[]>;
  addProjectKnowledge(
    projectId: string,
    documentId: string,
  ): Promise<AddProjectKnowledgeResult>;
  removeProjectKnowledge(
    projectId: string,
    documentId: string,
  ): Promise<RemoveProjectKnowledgeResult>;
  listStyles(): Promise<StyleTemplate[]>;
  /** 主进程弹出文件选择后读出版式，返回待核对的草稿，不直接入库。 */
  importStyle(): Promise<ImportStyleTemplateResult>;
  saveStyle(
    request: SaveStyleTemplateRequest,
  ): Promise<SaveStyleTemplateResult>;
  copyStyle(styleId: string): Promise<CopyStyleTemplateResult>;
  deleteStyle(styleId: string): Promise<DeleteStyleTemplateResult>;
  previewStyle(styleId: string): Promise<PreviewStyleTemplateResult>;
}
