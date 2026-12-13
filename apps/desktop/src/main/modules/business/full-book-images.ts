import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BusinessDraftSnapshot } from "@chengtou/contracts";
import { parseImageIds, resolveLibraryImages } from "./business-fill-docx";

const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

export function businessImageManifest(fields: BusinessDraftSnapshot["fields"]) {
  const ids = new Set(
    fields
      .filter(
        (row) =>
          row.kind === "attachment" &&
          row.status === "filled" &&
          !row.signature,
      )
      .flatMap(parseImageIds),
  );
  if (!ids.size) return undefined;
  return resolveLibraryImages([...ids]).map(({ id, bytes }) => ({
    id,
    sha256: digest(bytes),
  }));
}

/** 只在冻结预检通过后落盘，项目内相同图片共用一份。 */
export function archiveBusinessImages(
  folder: string,
  business?: BusinessDraftSnapshot,
) {
  if (!business?.images?.length) return;
  const dir = join(folder, "exports", "business-images");
  mkdirSync(dir, { recursive: true });
  for (const { id, sha256 } of business.images) {
    const [image] = resolveLibraryImages([id]);
    if (!image || digest(image.bytes) !== sha256)
      throw new Error("商务附件已变化，请重新预检。");
    writeFileSync(join(dir, sha256), image.bytes, { mode: 0o600 });
  }
}

export function frozenImageReader(
  folder: string,
  business: BusinessDraftSnapshot,
) {
  const locked = new Map(
    business.images?.map((image) => [image.id, image.sha256]),
  );
  return (ids: string[]) =>
    ids.flatMap((id) => {
      const sha = locked.get(id);
      if (!sha) return [];
      if (!/^[a-f0-9]{64}$/.test(sha))
        throw new Error("商务附件快照摘要无效。");
      const bytes = readFileSync(
        join(folder, "exports", "business-images", sha),
      );
      if (digest(bytes) !== sha)
        throw new Error("商务附件归档已变化，无法按快照合册。");
      return [{ id, bytes }];
    });
}
