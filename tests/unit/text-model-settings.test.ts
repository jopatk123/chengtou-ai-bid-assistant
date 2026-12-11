import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { TextModelSettingsStore } from "../../apps/desktop/src/main/infra/config/text-model-settings";

let folder: string;
let store: TextModelSettingsStore;
const model = {
  baseUrl: "https://model.invalid/v1",
  model: "test-model",
  jsonMode: true,
  timeoutMs: 5_000,
};
const secret = "development-test-key";

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "chengtou-config-"));
  store = new TextModelSettingsStore(folder);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function readRevision() {
  const state = store.read();
  if (state.status === "unreadable") throw new Error("config not readable");
  return state.revision;
}

test("saves and reopens a configured model without exposing its key to the renderer", () => {
  const settings = store.read();
  expect(settings.status).toBe("empty");
  const result = store.save({
    expectedRevision: readRevision(),
    model,
    apiKey: secret,
  });
  expect(result).toMatchObject({
    status: "saved",
    settings: { status: "ready", model },
  });
  expect(JSON.stringify(result)).not.toContain(secret);
  expect(new TextModelSettingsStore(folder).activeModel()).toEqual({
    ...model,
    apiKey: secret,
  });
  if (process.platform !== "win32")
    expect(statSync(join(folder, "user_config.json")).mode & 0o777).toBe(0o600);
});

test("preserves unknown settings and the current key while rejecting stale edits", () => {
  const primary = join(folder, "user_config.json");
  writeFileSync(
    primary,
    JSON.stringify({
      defaults: { sectionWords: 100 },
      textModel: {
        ...model,
        apiKey: secret,
        future: "persisted",
      },
    }),
  );
  const revision = readRevision();
  const update = { ...model, timeoutMs: 10_000 };
  expect(store.save({ expectedRevision: revision, model: update }).status).toBe(
    "saved",
  );
  expect(store.save({ expectedRevision: revision, model }).status).toBe(
    "changed",
  );
  expect(JSON.parse(readFileSync(primary, "utf8"))).toEqual({
    defaults: { sectionWords: 100 },
    textModel: { ...update, apiKey: secret, future: "persisted" },
  });
});

test("recovers from the last valid backup and preserves that backup on repair", () => {
  const primary = join(folder, "user_config.json");
  const backup = join(folder, "user_config.backup.json");
  expect(
    store.save({ expectedRevision: readRevision(), model, apiKey: secret })
      .status,
  ).toBe("saved");
  expect(
    store.save({
      expectedRevision: readRevision(),
      model: { ...model, model: "second" },
    }).status,
  ).toBe("saved");
  const prior = readFileSync(backup, "utf8");
  writeFileSync(primary, "not readable JSON");
  expect(store.read()).toMatchObject({
    status: "ready",
    recovered: true,
    model,
  });
  expect(store.save({ expectedRevision: readRevision(), model }).status).toBe(
    "saved",
  );
  expect(readFileSync(backup, "utf8")).toBe(prior);
  expect(store.read()).toMatchObject({
    status: "ready",
    recovered: false,
    model,
  });
});

test("rejects invalid provider settings without modifying the saved model", async () => {
  await expect(store.test(readRevision())).resolves.toEqual({
    status: "unavailable",
  });
  expect(
    store.save({
      expectedRevision: readRevision(),
      model: { ...model, baseUrl: "https://model.invalid/v1?key=invalid" },
      apiKey: secret,
    }),
  ).toEqual({ status: "invalid" });
  expect(store.read().status).toBe("empty");
});
