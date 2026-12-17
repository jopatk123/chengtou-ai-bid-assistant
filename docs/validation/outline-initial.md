# 初始目录生成验证

2026-12-17，设置页连接测试通过后，目录页对 `glm-5.3-flashx` 报 `outline.suggestInitial` 失败，原因为 `incomplete`。连接测试只发送固定短句且 `max_tokens=512`；目录生成原先固定 `max_tokens=8192`，推理模型的思考计入输出上限。

用 11 个格式章节、9 项合成技术评分（不发送用户标书）实测：16384 上限约 53 秒返回完整 JSON，`finish_reason=stop`，8815 输出 tokens 中思考占 5862。该用量已超过原 8192 上限，且模型在额度用尽前自行停止。此后全部文本任务统一 `max_tokens=32768`、思考档 `low`（网关无 medium）。解析被截断时仍先拆原文，不再加长上限。

## 可重复测试

- `npm test -- tests/unit/glm-models.test.ts tests/unit/initial-outline-request.test.ts` 检查统一输出上限、最低思考档和超时抬高。
- `npm run test:integration -- tests/integration/initial-outline.test.ts tests/integration/tender-agent.test.ts` 回归目录采纳与智能解析截断拆分。
