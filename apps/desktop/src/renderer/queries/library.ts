import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";

/** 敏感字段只用于商务回填，界面一律脱敏展示（FR-LIB-10）。 */
export type SensitiveValue = { masked: string } | null;

export type CompanyProfile = {
  name: string;
  creditCode: SensitiveValue;
  legalRepresentative: string | null;
  address: string | null;
  phone: SensitiveValue;
  bank: SensitiveValue;
  bankAccount: SensitiveValue;
  updatedAt: string;
};

export type Certificate = {
  id: string;
  name: string;
  number: string;
  issuer: string;
  validUntil: string | null;
  images: number;
};

export type Employee = {
  id: string;
  name: string;
  role: string;
  title: string;
  education: string;
  major: string;
  certificates: string[];
  phone: SensitiveValue;
  hasPhoto: boolean;
};

export type Performance = {
  id: string;
  project: string;
  client: string;
  amountWan: number;
  completedAt: string;
  role: string;
  proofs: number;
};

export type LibraryImage = {
  id: string;
  name: string;
  category: string;
  tags: string[];
  sizeBytes: number;
  /** 被项目引用的次数；被引用时不能直接删除（FR-LIB-05）。 */
  references: number;
};

export type KnowledgeDoc = {
  id: string;
  name: string;
  category: string;
  chunks: number;
  importedAt: string;
  status: "ready" | "indexing" | "failed";
};

export type StyleTemplate = {
  id: string;
  name: string;
  builtin: boolean;
  summary: string;
  updatedAt: string;
};

export type Library = {
  company: CompanyProfile;
  certificates: Certificate[];
  employees: Employee[];
  performances: Performance[];
  images: LibraryImage[];
  knowledge: KnowledgeDoc[];
  styles: StyleTemplate[];
};

export function useLibrary() {
  return useQuery({
    queryKey: ["library"],
    queryFn: async () => (await dataSource()).getLibrary(),
  });
}
