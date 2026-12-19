import { expect, test } from "vitest";
import { discoveryProbes } from "../../apps/desktop/src/main/modules/template/template-discovery";

test("附件探查跳过目录、签字定义和填写说明，保留明确的提交位置", () => {
  const lines = [
    "③招标文件规定的价格扣除证明材料（若有）",
    "三-1小微企业证明材料（若有）",
    "1.3涉及“投标人代表签字”：",
    "（1）不接受联合体投标的，指由投标人的单位负责人签字。",
    "1、请投标人按照实际情况编制填写，并提供相应证明材料。",
    "2、投标人提供的财务报告复印件应符合下列规定：",
    "附：单位负责人身份证复印件",
    "现附上我方缴纳的社会保险凭据复印件。",
  ];
  const probes = discoveryProbes(
    lines.map((text, ordinal) => ({ ordinal, kind: "paragraph", text })),
    [{ id: "chapter", startBlock: 0, endBlock: lines.length }],
  );
  expect(probes.map((p) => p.context)).toEqual(lines.slice(-2));
});
