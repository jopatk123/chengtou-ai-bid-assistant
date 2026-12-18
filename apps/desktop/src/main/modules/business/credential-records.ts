import type { DatabaseSync } from "node:sqlite";
import type {
  LibraryCertificate,
  LibraryPerformance,
} from "@chengtou/contracts";
import { hasTable } from "../../infra/db/table-columns";
import { readCertificate } from "../library/certificates";
import { readPerformance } from "../library/performances";

export type CredentialRecords = {
  certificates: LibraryCertificate[];
  performances: LibraryPerformance[];
};

/**
 * 只读已打开的资信库，取出证书与业绩全量记录，供商务标本地匹配。
 * 不外传、不改库；表或列缺失时按空值跳过，不做 20 条截断。
 */
export function readCredentialRecords(db: DatabaseSync): CredentialRecords {
  // 匹配不依赖行顺序，同名项一律留给用户核对。
  return {
    certificates: hasTable(db, "credential_certificate")
      ? db
          .prepare("SELECT * FROM credential_certificate")
          .all()
          .map(readCertificate)
      : [],
    performances: hasTable(db, "credential_performance")
      ? db
          .prepare("SELECT * FROM credential_performance")
          .all()
          .map(readPerformance)
      : [],
  };
}
