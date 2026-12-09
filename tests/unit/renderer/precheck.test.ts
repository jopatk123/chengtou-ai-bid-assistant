import { describe, expect, it } from "vitest";
import {
  groupByOutcome,
  issueOutcome,
} from "../../../apps/desktop/src/renderer/features/workbench/steps/export/precheck";
import type {
  BlockingRule,
  PrecheckIssue,
} from "../../../apps/desktop/src/renderer/queries/export";

const issue = (id: string, blocks: BlockingRule): PrecheckIssue => ({
  id,
  category: "测试",
  message: id,
  blocks,
  step: "writing",
});

describe("导出预检归类（功能需求 §5.9）", () => {
  it("无法组装的问题草稿与定稿都阻止", () => {
    expect(issueOutcome(issue("a", "always"), "draft")).toBe("block");
    expect(issueOutcome(issue("a", "always"), "final")).toBe("block");
  });

  it("待填写、待复核等草稿保留占位，定稿阻止", () => {
    expect(issueOutcome(issue("b", "final"), "draft")).toBe("keep");
    expect(issueOutcome(issue("b", "final"), "final")).toBe("block");
  });

  it("已确认的不适用只记入清单", () => {
    expect(issueOutcome(issue("c", "never"), "final")).toBe("note");
  });

  it("按导出类型分组且不丢项", () => {
    const issues = [
      issue("a", "always"),
      issue("b", "final"),
      issue("c", "never"),
    ];
    const draft = groupByOutcome(issues, "draft");
    expect(draft.block.map((item) => item.id)).toEqual(["a"]);
    expect(draft.keep.map((item) => item.id)).toEqual(["b"]);
    expect(
      groupByOutcome(issues, "final").block.map((item) => item.id),
    ).toEqual(["a", "b"]);
  });
});
