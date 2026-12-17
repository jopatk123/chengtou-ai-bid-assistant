import { expect, test, vi } from "vitest";
import type { LookupAddress, LookupAllOptions } from "node:dns";
import {
  BlockedImageAddress,
  publicImageLookup,
  downloadPublicImage,
} from "../../apps/desktop/src/main/infra/ai/image-download";

const lookup = vi.hoisted(() =>
  vi.fn<
    (
      host: string,
      options: LookupAllOptions,
      done: (err: null, addresses: LookupAddress[]) => void,
    ) => void
  >(),
);
vi.mock("node:dns", () => ({ lookup }));

function resolveImage(addresses: string[], all: boolean) {
  lookup.mockImplementationOnce((_name, _opts, callback) => {
    callback(
      null,
      addresses.map((address) => ({ address, family: 4 })),
    );
  });
  const done = vi.fn();
  publicImageLookup("images.example.test", { all }, done);
  return done;
}

test("跨域图片连接遇到混合内网解析时整次拒绝", () => {
  expect(resolveImage(["8.8.8.8", "192.168.1.3"], true)).toHaveBeenCalledWith(
    expect.any(BlockedImageAddress),
    "",
  );
  expect(resolveImage(["127.0.0.1"], false)).toHaveBeenCalledWith(
    expect.any(BlockedImageAddress),
    "",
  );
});

test("只把本次解析校验过的地址交给连接", () => {
  expect(resolveImage(["8.8.8.8"], false)).toHaveBeenCalledWith(
    null,
    "8.8.8.8",
    4,
  );
  expect(resolveImage(["8.8.8.8"], true)).toHaveBeenCalledWith(null, [
    { address: "8.8.8.8", family: 4 },
  ]);
});

test("实际 HTTPS 连接使用受限解析器，拒绝内网解析结果", async () => {
  lookup.mockImplementationOnce((_host, _opts, done) =>
    queueMicrotask(() => done(null, [{ address: "127.0.0.1", family: 4 }])),
  );
  await expect(
    downloadPublicImage(
      new URL("https://images.example.test/p.png"),
      AbortSignal.timeout(1000),
    ),
  ).rejects.toBeInstanceOf(BlockedImageAddress);
});

test("代理虚拟地址可用于 HTTPS 域名，但混入内网地址仍拒绝", () => {
  expect(resolveImage(["198.18.0.77"], false)).toHaveBeenCalledWith(
    null,
    "198.18.0.77",
    4,
  );
  expect(resolveImage(["198.19.0.1", "10.0.0.1"], true)).toHaveBeenCalledWith(
    expect.any(BlockedImageAddress),
    "",
  );
});
