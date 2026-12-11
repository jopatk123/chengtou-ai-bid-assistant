import type {
  LibraryAsset,
  LibraryCertificate,
  LibraryCompanyProfile,
  LibraryEmployee,
  LibraryPerformance,
} from "@chengtou/contracts";
import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";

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
  /** 企业信息尚未录入时为 `null`；其余条目仍可维护。 */
  company: LibraryCompanyProfile | null;
  certificates: LibraryCertificate[];
  employees: LibraryEmployee[];
  performances: LibraryPerformance[];
  images: LibraryAsset[];
  knowledge: KnowledgeDoc[];
  styles: StyleTemplate[];
};

export function useLibrary() {
  return useQuery({
    queryKey: ["library"],
    queryFn: async () => (await dataSource()).getLibrary(),
  });
}
