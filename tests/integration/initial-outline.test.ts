import { expect, test } from "vitest";
import { initialOutlineRequest } from "@chengtou/contracts";
import { prepareOutlineBasis } from "./support/outline";
import {
  suggestInitialOutline,
  resolveProposal,
} from "../../apps/desktop/src/main/modules/outline/initial-outline";
import {
  readOutlineDraft,
  saveOutlineDraft,
} from "../../apps/desktop/src/main/outline-draft";
import { technicalScores } from "../../apps/desktop/src/main/technical-scores";
import { readOutlineScoreMappings } from "../../apps/desktop/src/main/outline-score-mapping";

test("AI 预览不写入，采纳原子保存，拒绝重复、遗漏和已变化的草稿", async () => {
  const basis = await prepareOutlineBasis();
  const { folder, version, confirmedAt, analysisRevision, candidates } = basis;
  try {
    const scores = technicalScores(folder).result!.items;
    const row = {
      candidate: null,
      title: "技术服务方案",
      reason: "集中响应",
      scores: scores.map((_, i) => "S" + (i + 1)),
    };
    for (const aliases of [[], [...row.scores, "S1"], ["S999"]]) {
      expect(() =>
        resolveProposal(
          { chapters: [{ ...row, scores: aliases }] },
          candidates,
          scores,
        ),
      ).toThrow();
    }
    const proposal = await suggestInitialOutline(
      folder,
      analysisRevision,
      {
        apiKey: "test-secret",
        baseUrl: "http://localhost",
        model: "test",
        jsonMode: true,
        timeoutMs: 10000,
      },
      async (_, messages) => {
        expect(JSON.stringify(messages)).not.toContain(scores[0].id);
        return {
          ok: true,
          content: JSON.stringify({ chapters: [row] }),
          elapsedMs: 1,
        };
      },
    );
    expect(readOutlineDraft(folder)).toBeNull();
    const request = initialOutlineRequest(
      proposal,
      version,
      confirmedAt,
      analysisRevision,
    );
    expect(() =>
      saveOutlineDraft(folder, {
        ...request,
        initialMappings: [
          ...request.initialMappings!,
          request.initialMappings![0],
        ],
      }),
    ).toThrow("映射无效");
    expect(readOutlineDraft(folder)).toBeNull();
    expect(saveOutlineDraft(folder, request).status).toBe("saved");
    expect(
      readOutlineScoreMappings(folder)?.items.map((i) => i.status),
    ).toEqual(scores.map(() => "mapped"));
    expect(() => saveOutlineDraft(folder, request)).toThrow("已有草稿");
  } finally {
    basis.cleanup();
  }
});
