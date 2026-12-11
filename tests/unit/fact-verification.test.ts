import { factNeedsVerification } from "@chengtou/contracts";
import { expect, test } from "vitest";

type Item = Parameters<typeof factNeedsVerification>[0];

const item = (overrides: Partial<Item> = {}): Item => ({
  sourceKind: "ai",
  version: 2,
  verifiedVersion: null,
  ...overrides,
});

test("只有 AI 补全值需要核实，核实后内容再变即重新待核实", () => {
  expect(factNeedsVerification(item())).toBe(true);
  expect(factNeedsVerification(item({ verifiedVersion: 2 }))).toBe(false);
  expect(factNeedsVerification(item({ verifiedVersion: 1 }))).toBe(true);
  expect(factNeedsVerification(item({ sourceKind: "user" }))).toBe(false);
  expect(
    factNeedsVerification(
      item({ sourceKind: "credential", verifiedVersion: 2 }),
    ),
  ).toBe(false);
});
