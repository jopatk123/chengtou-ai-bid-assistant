import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { OpenXmlService } from "../../apps/desktop/src/main/infra/openxml/service";

// 用当前 Node 跑假助手，使进程的提前退出、迟到消息和重启都走真实管道。
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: (
      binary: string,
      args: string[],
      options: import("node:child_process").SpawnOptions,
    ) => actual.spawn(process.execPath, [binary, ...args], options),
  };
});

function setup(script: string) {
  const folder = mkdtempSync(join(tmpdir(), "helper-lifecycle-"));
  const binary = join(folder, "helper.cjs");
  writeFileSync(binary, script);
  const service = new OpenXmlService(folder, { binary, manifest: null });
  return {
    service,
    folder,
    async close() {
      await service.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

test.each([
  ["process.exit(2)", "已退出"],
  ["setInterval(()=>{},1000)", "启动超时"],
  [
    'console.log(JSON.stringify({v:1,type:"ready",protocol:2}));setInterval(()=>{},1000)',
    "协议版本",
  ],
])("启动失败能结束等待并保留任务现场 %s", async (script, message) => {
  const fixture = setup(script);
  try {
    await expect(fixture.service.ping({ timeoutMs: 1000 })).rejects.toThrow(
      message,
    );
    expect(readdirSync(join(fixture.folder, "failures"))).toHaveLength(1);
  } finally {
    await fixture.close();
  }
});

test("任务超时后队列重建进程，其他任务的 done 不结束当前等待", async () => {
  const fixture = setup(`
    const fs=require("node:fs"),path=require("node:path"),dir=process.argv.at(-1);
    const send=(fields)=>console.log(JSON.stringify({v:1,...fields}));
    send({type:"ready",protocol:1});
    require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
      const {job}=JSON.parse(line);
      if (!fs.existsSync(path.join(dir,"failures"))) return;
      send({type:"done",job:"expired",ok:true});
      setTimeout(()=>{
        fs.writeFileSync(path.join(dir,"openxml-jobs",job,"result.json"),
          JSON.stringify({v:1,job,ok:true,action:"ping",data:{protocol:1}}));
        send({type:"done",job,ok:true});
      },20);
    });
  `);
  try {
    const first = fixture.service.ping({ timeoutMs: 800 });
    const next = fixture.service.ping({ timeoutMs: 2000 });
    await expect(first).rejects.toThrow("任务超时");
    await expect(next).resolves.toMatchObject({ protocol: 1 });
    expect(readdirSync(join(fixture.folder, "openxml-jobs"))).toEqual([]);
  } finally {
    await fixture.close();
  }
});

test("关闭会话取消排队任务，不能再次拉起助手", async () => {
  const fixture = setup("setInterval(()=>{},1000)");
  try {
    const jobs = [fixture.service.ping(), fixture.service.ping()];
    await Promise.resolve();
    await fixture.service.close();
    for (const job of jobs) await expect(job).rejects.toThrow("关闭");
    expect(readdirSync(join(fixture.folder, "failures"))).toHaveLength(1);
  } finally {
    await fixture.close();
  }
});
