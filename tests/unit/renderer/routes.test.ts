import { describe, expect, it } from "vitest";
import {
  formatRoute,
  parseRoute,
} from "../../../apps/desktop/src/renderer/app/routes";

describe("渲染层路由", () => {
  it("空地址与未知地址回到项目列表", () => {
    expect(parseRoute("")).toEqual({ name: "projects" });
    expect(parseRoute("#/unknown")).toEqual({ name: "projects" });
    expect(parseRoute("#/workbench/%E0%A4%A/outline")).toEqual({
      name: "projects",
    });
  });

  it("工作台地址解析项目与步骤，非法步骤被忽略", () => {
    expect(parseRoute("#/workbench/p-1/analysis")).toEqual({
      name: "workbench",
      projectId: "p-1",
      step: "analysis",
    });
    expect(parseRoute("#/workbench/p-1/bogus")).toEqual({
      name: "workbench",
      projectId: "p-1",
    });
  });

  it("任务链接保留写作小节编号，支持从地址重开", () => {
    const route = {
      name: "workbench",
      projectId: "p-1",
      step: "writing",
      chapterId: "章/2",
    } as const;
    expect(parseRoute(formatRoute(route))).toEqual(route);
    expect(parseRoute("#/workbench/p-1/writing")).toEqual({
      name: "workbench",
      projectId: "p-1",
      step: "writing",
    });
  });

  it("格式化与解析互逆，项目 ID 会编码", () => {
    const route = {
      name: "workbench",
      projectId: "项目 A/1",
      step: "outline",
    } as const;
    expect(formatRoute(route)).toBe(
      `#/workbench/${encodeURIComponent("项目 A/1")}/outline`,
    );
    expect(parseRoute(formatRoute(route))).toEqual(route);
    expect(parseRoute(formatRoute({ name: "settings" }))).toEqual({
      name: "settings",
    });
  });
});
