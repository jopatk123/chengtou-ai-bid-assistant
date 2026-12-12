import type {
  LibraryAsset,
  LibraryCertificate,
  LibraryCompanyProfile,
  LibraryEmployee,
  LibraryPerformance,
  KnowledgeDocument,
  StyleTemplate,
} from "@chengtou/contracts";
import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";

export type KnowledgeDoc = KnowledgeDocument;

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
