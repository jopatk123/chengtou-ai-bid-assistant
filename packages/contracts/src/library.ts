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

export interface LibraryBridge {
  getProfile(): Promise<LibraryCompanyProfile | null>;
  saveProfile(
    request: SaveLibraryProfileRequest,
  ): Promise<SaveLibraryProfileResult>;
}
