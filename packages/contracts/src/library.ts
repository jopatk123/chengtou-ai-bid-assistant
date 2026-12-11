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

export interface LibraryBridge {
  getProfile(): Promise<LibraryCompanyProfile | null>;
  saveProfile(
    request: SaveLibraryProfileRequest,
  ): Promise<SaveLibraryProfileResult>;
  listAssets(): Promise<LibraryAsset[]>;
  addAssets(request: AddLibraryAssetRequest): Promise<AddLibraryAssetsResult>;
  deleteAsset(assetId: string): Promise<DeleteLibraryAssetResult>;
  openAsset(assetId: string): Promise<void>;
}
