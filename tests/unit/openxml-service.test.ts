import { describe, expect, test } from "vitest";
import { newJobId } from "../../apps/desktop/src/main/infra/openxml/service";
import {
  activateOpenXmlProject,
  closeOpenXml,
  openXmlService,
} from "../../apps/desktop/src/main/infra/openxml/session";

describe("助手任务编号", () => {
  test("时间戳加随机后缀，只含协议允许的字符", () => {
    const job = newJobId(new Date("2026-12-12T08:00:00.000Z"));
    expect(job).toMatch(/^[A-Za-z0-9._-]{1,64}$/u);
    expect(job.startsWith("20261212080000-")).toBe(true);
    expect(newJobId()).not.toBe(newJobId());
  });
});

describe("助手会话跟随活动项目", () => {
  test("同一项目复用同一个助手，换项目后旧会话关闭", async () => {
    activateOpenXmlProject("/tmp/project-a");
    const first = openXmlService();
    expect(openXmlService()).toBe(first);
    activateOpenXmlProject("/tmp/project-b");
    const second = openXmlService();
    expect(second).not.toBe(first);
    await expect(first!.run("ping", {})).rejects.toThrow("关闭");
    await closeOpenXml();
    expect(openXmlService()).toBeNull();
  });
});
