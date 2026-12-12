import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import type { Plugin } from "vite";

const rendererContentSecurityPolicy: Plugin = {
  name: "renderer-content-security-policy",
  apply: "build",
  transformIndexHtml: {
    order: "pre",
    handler: () => [
      {
        tag: "meta",
        attrs: {
          "http-equiv": "Content-Security-Policy",
          content:
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
        },
        injectTo: "head-prepend",
      },
    ],
  },
};

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react(), tailwindcss(), rendererContentSecurityPolicy],
    resolve: {
      alias: { "@brand": resolve(__dirname, "../../resources/brand") },
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, "src/renderer/index.html"),
          // 隐藏渲染窗口的入口：主进程用它把 Mermaid 源码渲染成 PNG（架构 §11.4）。
          figure: resolve(__dirname, "src/renderer/figure/index.html"),
        },
      },
    },
  },
});
