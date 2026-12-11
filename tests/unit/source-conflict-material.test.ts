import { expect, test } from "vitest";
import type { AddendumSourceRef } from "@chengtou/contracts";
import {
  buildConflictModelMaterial,
  checkConflictModelReply,
  prepareConflictModelRequest,
} from "../../apps/desktop/src/main/modules/ingest/conflict-model-material";
import type { ConflictModelBasis } from "../../apps/desktop/src/main/modules/ingest/conflict-model-basis";

function ref(fileId: string, ordinal: number): AddendumSourceRef {
  return { fileId, generation: 1, ordinal, label: `${fileId} · 块 ${ordinal}` };
}

const basis: ConflictModelBasis = {
  status: "ready",
  basisKey: "a".repeat(64),
  reviewBlocks: [
    {
      key: "addendum:1:10",
      text: "投标保证金调整为人民币 3 万元。",
      knownKind: null,
      knownClause: null,
      source: ref("addendum", 10),
    },
    {
      key: "addendum:1:11",
      text: "4.2.4 车辆配置：删除抢修车辆不少于 2 辆。",
      knownKind: "repeal",
      knownClause: "4.2.4",
      source: ref("addendum", 11),
    },
  ],
  originals: [
    { text: "第四条 投标保证金：人民币 5 万元。", source: ref("tender", 11) },
    {
      text: "4.2.4 车辆配置：抢修车辆不少于 2 辆。",
      source: ref("tender", 12),
    },
  ],
  excludedSensitive: 2,
};

test("材料只带别名，本机出处不进模型可见的 JSON", () => {
  const material = buildConflictModelMaterial(basis);
  if (material.status === "blocked") throw new Error("依据齐备时应可生成材料");
  expect(material.data.addenda).toEqual([
    {
      id: "addendum-1",
      text: "投标保证金调整为人民币 3 万元。",
      knownKind: null,
      knownClause: null,
    },
    {
      id: "addendum-2",
      text: "4.2.4 车辆配置：删除抢修车辆不少于 2 辆。",
      knownKind: "repeal",
      knownClause: "4.2.4",
    },
  ]);
  expect(material.data.originals.map(({ id }) => id)).toEqual([
    "original-1",
    "original-2",
  ]);
  expect(material.materialJson).not.toContain("tender");
  expect(material.materialJson).not.toContain("块");
  // 本机出处单独保留，供回复还原真实块号。
  expect(material.addenda).toEqual([
    { alias: "addendum-1", key: "addendum:1:10", source: ref("addendum", 10) },
    { alias: "addendum-2", key: "addendum:1:11", source: ref("addendum", 11) },
  ]);
  expect(material.originals).toEqual([
    { alias: "original-1", source: ref("tender", 11) },
    { alias: "original-2", source: ref("tender", 12) },
  ]);
  expect(material.materialBytes).toBe(
    Buffer.byteLength(material.materialJson, "utf8"),
  );
});

test("依据不齐时不出材料", () => {
  for (const status of [
    "sources_required",
    "no_addenda",
    "nothing_to_review",
  ] as const)
    expect(buildConflictModelMaterial({ status })).toEqual({
      status: "blocked",
      reason: status,
    });
});

test("回复按别名还原为真实出处，同一块只保留一条", () => {
  const material = buildConflictModelMaterial(basis);
  if (material.status === "blocked") throw new Error("依据齐备时应可生成材料");
  expect(
    checkConflictModelReply(
      JSON.stringify({
        items: [
          {
            addendumId: "addendum-1",
            kind: "modify",
            originalId: "original-1",
          },
          // 同一块重复报告时只取第一条。
          {
            addendumId: "addendum-1",
            kind: "repeal",
            originalId: "original-2",
          },
          { addendumId: "addendum-2", kind: "repeal", originalId: null },
        ],
      }),
      material,
    ),
  ).toEqual({
    status: "ready",
    findings: [
      { key: "addendum:1:10", kind: "modify", original: ref("tender", 11) },
      { key: "addendum:1:11", kind: "repeal" },
    ],
  });
  expect(checkConflictModelReply("{}", material)).toEqual({
    status: "invalid_output",
    reason: "schema",
  });
  expect(
    checkConflictModelReply(
      JSON.stringify({
        items: [{ addendumId: "addendum-9", kind: "add", originalId: null }],
      }),
      material,
    ),
  ).toEqual({ status: "invalid_output", reason: "addendum" });
  expect(checkConflictModelReply("x".repeat(256 * 1024 + 1), material)).toEqual(
    { status: "invalid_output", reason: "size" },
  );
});

test("候选原文过多时按与补遗块的相近度收敛", () => {
  const many: ConflictModelBasis = {
    ...basis,
    originals: [
      { text: "投标保证金为人民币 5 万元。", source: ref("tender", 1) },
      ...Array.from({ length: 80 }, (_, index) => ({
        text: `无关条款 ${index}：本章按招标文件执行。`,
        source: ref("tender", index + 2),
      })),
    ],
  };
  const material = buildConflictModelMaterial(many);
  if (material.status === "blocked") throw new Error("依据齐备时应可生成材料");
  expect(material.originals.length).toBeLessThanOrEqual(60);
  expect(material.originals.map(({ source }) => source.ordinal)).toContain(1);
  // 送检的候选按块号排序，编号稳定可复现。
  expect(material.originals.map(({ source }) => source.ordinal)).toEqual(
    [...material.originals.map(({ source }) => source.ordinal)].sort(
      (a, b) => a - b,
    ),
  );
});

test("请求超过调用上限时不发送", () => {
  const huge: ConflictModelBasis = {
    ...basis,
    reviewBlocks: Array.from({ length: 400 }, (_, index) => ({
      key: `addendum:1:${index}`,
      text: "条款".repeat(400),
      knownKind: null,
      knownClause: null,
      source: ref("addendum", index),
    })),
  };
  expect(prepareConflictModelRequest(huge)).toEqual({
    status: "blocked",
    reason: "request_limit",
  });
});
