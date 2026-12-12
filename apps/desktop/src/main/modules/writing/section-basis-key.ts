import { createHash } from "node:crypto";

/** 本地起草配方；改动取值意味着所有本地正文的依据口径变了。 */
const recipe = "local_service_period:v1";

/**
 * 单章本地正文的依据指纹：只由目录确认、服务期限确认和章节身份决定。
 * 相邻章节提要判断「这一节的正文是否还对应当前依据」时也用同一算法，
 * 避免同一个口径在两处各写一遍。
 */
export function readSectionBasisKey({
  outlineConfirmationId,
  periodConfirmationId,
  chapterId,
  nodeKey,
}: {
  outlineConfirmationId: string;
  periodConfirmationId: string;
  chapterId: string;
  nodeKey?: string;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        recipe,
        outlineConfirmationId,
        periodConfirmationId,
        chapterId,
        ...(nodeKey ? [nodeKey] : []),
      ]),
    )
    .digest("hex");
}
