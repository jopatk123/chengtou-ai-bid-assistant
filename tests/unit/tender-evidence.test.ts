import { test, expect } from "vitest";
import {
  checkedFinding,
  type Evidence,
} from "../../apps/desktop/src/main/modules/analysis/evidence";

test("清单序号误作行号时仅用当前材料的唯一长引文重新定位并保留待核对", () => {
  const quote = "投标文件须按规定的格式编制并提交。";
  const raw = {
    id: 1,
    quote,
    label: "格式",
    group: "编制要求",
    action: "检查投标格式",
  };
  const entry: Evidence = {
    id: 9,
    ordinal: 7,
    text: quote,
    fileId: "tender",
    file: 1,
    generation: 1,
    location: "块 7",
  };
  const seen = new Map([[9, entry]]);
  expect(checkedFinding(raw, seen)).toMatchObject({
    ordinal: 7,
    keepPending: true,
    status: "待核对",
  });
  expect(checkedFinding({ ...raw, quote: "投标文件" }, seen)).toBeUndefined();
  expect(
    checkedFinding({ ...raw, quote: quote + "其他" }, seen),
  ).toBeUndefined();
  seen.set(10, { ...entry, id: 10, ordinal: 8 });
  expect(checkedFinding(raw, seen)).toBeUndefined();
  expect(checkedFinding({ ...raw, id: 10 }, seen)?.ordinal).toBe(8);
});
