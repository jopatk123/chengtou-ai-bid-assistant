import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/out/**",
      "**/dist/**",
      "**/build/**",
      "**/release/**",
      "coverage/**",
      "test-results/**",
      "playwright-report/**",
      "samples/**",
      "测试项目/**",
      "vendor/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
