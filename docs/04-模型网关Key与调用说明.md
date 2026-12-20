# 模型网关 Key 与调用说明

两个key用于agent开发过程中测试项目使用，agent可以直接使用进行相关测试，使用后需要在本文档记录key剩余可用额度；
用户明确两个key可以明文进入git跟踪，已明确知道风险，agent可以直接使用；

## 网关信息

| 项 | 值 |
| --- | --- |
| 网关根地址 | `https://token.ctxjj.com:8443`（浏览器打开是网关首页，不是 API 地址） |
| OpenAI 兼容地址 | `https://token.ctxjj.com:8443/v1` —— **应用「设置 → 文本模型 / 图像模型」的 Base URL 填这个**（应用会对只填到域名/端口的根地址自动补 `/v1`，但手动写全更清晰） |
| 认证方式 | `Authorization: Bearer <Key>` |
| Claude 协议认证 | `x-api-key: <文本 Key>` |

## 两个 Key

| 用途 | Key | 可用模型（2026-12-15 `/v1/models` 实测） |
| --- | --- | --- |
| 文本 | `sk-1Q11hHGSZ6fxL8rAus36fR81Ydp8qjTe9Wr6xmbkCV3p8mR7` | `glm-5.4`（推荐：对话、文本生成、JSON 对象模式）、`glm-5.3-flashx`、`glm-5.3-flash`（后两者为推理模型，短 `max_tokens` 会被思考耗尽正文）；**`deepseek-flash` 已无权限（403）** |
| 视频/图像 | `sk-GxkRkM7un8dCVAgjSJrPnv33igUjUd1Q6dyrQt2E65rtd1L0` | 生图：`doubao-seedream-5-0-flash-260915`（推荐）、`doubao-seedream-5-0-pro-260628`、`doubao-seedream-5-5-261028`；生视频：`doubao-seedance-2-5-flash-261115`、`doubao-seedance-2-0-260128`、`doubao-seedance-2-0-mini-260615` |

## 验证命令

查 Key 是否有效、类型是否正确：

```bash
curl https://token.ctxjj.com:8443/v1/models \
  -H "Authorization: Bearer <Key>"

curl https://token.ctxjj.com:8443/v1/dashboard/billing/subscription \
  -H "Authorization: Bearer <Key>"

curl "https://token.ctxjj.com:8443/v1/dashboard/billing/usage?start_date=2026-11-01&end_date=2026-12-07" \
  -H "Authorization: Bearer <Key>"
```

文本对话：

```bash
curl https://token.ctxjj.com:8443/v1/chat/completions \
  -H "Authorization: Bearer <文本 Key>" \
  -H "Content-Type: application/json" \
  -d '{"model":"glm-5.4","messages":[{"role":"user","content":"只回复两个字：可用"}],"max_tokens":512}'
```

生图：

```bash
curl https://token.ctxjj.com:8443/v1/images/generations \
  -H "Authorization: Bearer <视频/图像 Key>" \
  -H "Content-Type: application/json" \
  -d '{"model":"doubao-seedream-5-0-flash-260915","prompt":"描述","size":"1920x1080","n":1,"response_format":"url","watermark":false}'
```

## 注意事项

- **文本 Key 当前可用模型都是推理模型**（`glm-5.4` / `glm-5.3-flashx` / `glm-5.3-flash`；`deepseek-flash` 已无权限，返回 403）：`reasoning_content` 计入 `completion_tokens`，`max_tokens` 过小会被思考耗尽，返回正文为空且 `finish_reason=length`（应用报「模型返回的不完整」）。2026-12-15 实测 `glm-5.4` 的 JSON 对象模式连接测试通过（`max_tokens=512`，约 3 秒），`glm-5.3-flash` 同参数 512 tokens 全用于思考、正文为空。连接测试与短调用首选 `glm-5.4`，`max_tokens` 至少 512。
- **应用里 Base URL 必须填 OpenAI 兼容地址 `https://token.ctxjj.com:8443/v1`**（至少带 `/v1`）：只填网关根地址会 POST 到网关首页，返回 HTTP 200 的 HTML 页面，应用解析 JSON 失败，表现为「模型返回的格式与当前设置不符」或「图像模型返回的格式无法识别」。应用自 2026-12-15 起对只填到域名/端口的地址自动补 `/v1`；更早的安装包仍须手填完整地址。
- 生图接口返回的是带签名的临时 URL（火山 TOS，`X-Tos-Expires=86400`），需要下载落盘，不能长期引用。
- 视频模型已在 `/v1/models` 中确认存在，但本项目尚未验证视频生成接口；提交视频任务会消耗额度且不可取消，验证时用最短时长。
- 余额/用量接口的字段名不可信：`soft_limit_usd`/`hard_limit_usd`/`system_hard_limit_usd` 实际是**人民币元**，`total_usage` 单位是**分（¥0.01）**，详见下文「余额与用量」。
- 网关没有可用的「剩余额度」接口：`/api/user/self`、`/api/user/dashboard`、`/api/user/quota` 对 Key 请求均返回 401 `ACCESS_TOKEN_LEGACY_RETIRED`，剩余额度只能由「总额度 − 累计用量」推算。

## 余额与用量

实测时间：2026-12-08（下表为当时快照；此后总额度上调、模型清单也有变化，最新余额见文末各日期记录）。网关是 new-api（响应头 `x-new-api-version: v1.0.0-rc.46-custom`），`/api/status` 公开了关键配置：`quota_display_type=CNY`、`usd_exchange_rate=7.3`、`quota_per_unit=500000`。

| 项 | 文本 Key | 视频/图像 Key |
| --- | --- | --- |
| 总额度（`hard_limit_usd` 字段，实为 ¥） | ¥350.00 | ¥150.00 |
| 累计用量（`total_usage`，单位：分） | 1328.48028 | 1211.97374 |
| 折算已用 | ≈ ¥13.28 | ≈ ¥12.12 |
| 剩余额度 | ≈ **¥336.72** | ≈ **¥137.88** |

- **字段名是假的**：名为 usd，实为人民币元。数值可精确还原为整数 quota：`23,972,603 ÷ 500000 × 7.3 = 350.0000038`（文本）、`10,273,973 ÷ 500000 × 7.3 = 150.0000058`（视频/图像）。
- **`total_usage` 是分，不是美分**。实测生一张图消耗 `11.99974`，对应 `¥0.12/张`：quota 8219 × 7.3 ÷ 500000 ≈ ¥0.1199974。
- `hard_limit_*` 返回的是总额度、不随花费变化（本次共花约 ¥0.12 后该值仍为 `350.0000038`），剩余额度必须用「总额度 − `total_usage`÷100」估算。
- 用量接口忽略 `start_date`/`end_date`（任意区间返回同一累计值）；实时性尚可，调用后约 1–3 秒更新，个别请求会延迟到下一次查询才体现。
- 用量按 Key 分别统计：文本 Key 只累计文本调用，视频/图像 Key 只累计生图/生视频。
- 剩余额度 = 总额度 − `total_usage` ÷ 100，按下式可直接算：文本 ¥350.00 − 1328.48028÷100 ≈ ¥336.72，视频/图像 ¥150.00 − 1211.97374÷100 ≈ ¥137.88（本次校验自身额外消耗约 ¥0.13，已包含在内）。

## 计费单价

`/api/pricing` 公开可查（无需鉴权），其计价表达式按 USD 写、汇率 7.3。换算成人民币后：

| 模型 | 单价 |
| --- | --- |
| `deepseek-flash` | 输入 ¥2/M tokens，输出 ¥8/M tokens，缓存命中 ¥0.04/M tokens |
| `doubao-seedream-5-0-flash-260915` | ¥0.12/张，≤1.5K 与 >1.5K 同价，参考图也按 ¥0.12/张 |
| `doubao-seedance-2-0-260128` | 按 tokens 计：无视频输入时 480p/720p ¥46/M、1080p ¥51/M；有视频输入时 480p/720p ¥28/M、1080p ¥31/M；**4K 分支表达式为 0**（未验证真实扣费） |

对账实测：一次 `deepseek-flash` 调用（3439 输入 + 51 输出 tokens）计 `0.72854` 分，按上表算得 ¥0.006878 + ¥0.000408 ≈ 0.7286 分，吻合。

## 实测记录（2026-12-08，模型清单此后有变，以文末 2026-12-15 记录为准）

| 项目 | 文本 Key | 视频/图像 Key |
| --- | --- | --- |
| `/v1/models` | 200，仅 `deepseek-flash` | 200，两个豆包模型 |
| 实际调用 | 200，回复「可用」（`max_tokens=256`） | 200，成功生成 1024×1024 图片 |
| 余额接口 | 200（字段名为 usd，实为 ¥350.00） | 200（实为 ¥150.00） |
| 用量接口 | 200（`total_usage` 1328.48028 分 ≈ ¥13.28） | 200（`total_usage` 1211.97374 分 ≈ ¥12.12） |
| 计费对账 | 一次 3439 入 + 51 出 tokens 调用记 0.72854 分，与 ¥2/¥8 每 M tokens 单价吻合 | 一张 1024×1024 图记 11.99974 分，与 ¥0.12/张 吻合 |

## 2026-12-11 文本验证用量更新

道路照明巡检和解析合成样本的跟进记录见 [阶段 0 验证记录](validation/phase-0.md)。调用后的文本 Key 总额度为 ¥1,000.00，累计用量 1330.89804 分，折算剩余约 ¥986.69。

道路照明图像样本调用后，视频/图像 Key 总额度为 ¥500.00，累计用量 1295.97192 分，折算剩余约 ¥487.04。

## 2026-12-15 模型权限与配置排查记录

- 文本 Key 的可用模型变为 `glm-5.4`、`glm-5.3-flashx`、`glm-5.3-flash`，`deepseek-flash` 返回 403 `This token has no access to model deepseek-flash`；图像 Key 新增 `doubao-seedream-5-0-pro-260628`、`doubao-seedream-5-5-261028`、`doubao-seedance-2-5-flash-261115`、`doubao-seedance-2-0-mini-260615`，`doubao-seedream-5-0-flash-260915` 仍可用。
- 应用设置里 Base URL 只填 `https://token.ctxjj.com:8443` 时，`POST /chat/completions` 与 `POST /images/generations` 都落到网关首页并返回 HTTP 200 的 HTML，应用解析失败、提示「模型返回的格式与当前设置不符」/「图像模型返回的格式无法识别」；补上 `/v1` 后路径正确。应用已改为对只填到域名/端口的根地址自动补 `/v1`。
- 连接测试等效请求实测：`glm-5.4`（`response_format: json_object`、`max_tokens=512`）3.1 秒、`finish_reason=stop`、正文 `{"status":"ok"}`，`reasoning_tokens=127`；`glm-5.3-flash` 同参数 12.3 秒、512 tokens 全部用于思考、正文为空、`finish_reason=length`。
- 应用设置页实测（新构建、临时配置里故意只填根地址，由应用自动补 `/v1`）：文本模型 `glm-5.4` 点「测试连接」显示「连接正常（2801 毫秒）」；图像模型 `doubao-seedream-5-0-flash-260915` 点「测试生图」显示「连接正常：7738 毫秒，生成 1920×1080 的 JPEG（69335 字节）」。
- 当前额度（2026-12-15 17:09 查询）：文本 Key 总额度 ¥1,000.00，累计用量 1412.44196 分，剩余约 **¥985.88**；视频/图像 Key 总额度 ¥500.00，累计用量 1307.97166 分，剩余约 **¥486.92**。

## 2026-12-16 招标智能解析验证

使用文本模型 glm-5.4 对合成园区巡检条款执行两轮验证，未发送用户项目文件。第二轮分段提取耗时约 78 秒，交叉复核约 37 秒，建议长文任务将单次超时设为 180 秒。记录详见[招标智能解析验证](validation/tender-agent.md)。

调用后查询文本 Key 总额度约 ¥1,000.00，累计用量 1447.87908 分，剩余约 **¥985.52**。本次未调用图像模型。

## 2026-12-17 招标智能解析高强度推理验证

`glm-5.3-flashx` 拒绝 `thinking.type=disabled`（HTTP 400，1210），网关提示支持 low、high、max。智能解析使用 `reasoning_effort=high`，实测网关接受 `max_tokens=32768`。56 条合成采购要求分 3 次请求，约 28 秒，每条都能定位原文，另有 1 个候选未通过校验。未发送用户标书。文本 Key 总额度约 ¥1,000.00，累计用量 1531.56044 分，剩余约 **¥984.68**。未调用图像模型。

## 2026-12-17 流式输出验证

使用 `glm-5.3-flashx` 高强度推理测试合成巡检条款，网关支持 `stream: true` 和 `stream_options.include_usage`。完整预览测试耗时约 2.75 秒，接收 7 次不同长度的正文快照，返回用量 34 输入、281 输出 tokens。仅发送合成内容。查询时文本 Key 累计用量 1531.60278 分，剩余约 **¥984.68**。未调用真实图像模型。

## 2026-12-17 目录生成截断验证

连接测试通过只说明短句可达。`glm-5.3-flashx` 对 11 个格式章节、9 项合成评分生成目录 JSON：`max_tokens=16384`，约 53 秒，`finish_reason=stop`，用量 657 输入、8815 输出（其中思考 5862）。输出 8815 已超过原先固定的 8192，会表现为 `incomplete`。此后全部文本任务（含连接测试、解析、目录、写作等）统一 `max_tokens=32768`、`reasoning_effort=low`（网关档位 low / high / max，无 medium）。解析截断后仍先拆原文。未发送用户标书。查询时文本 Key 总额度约 ¥1,000.00，累计用量 1812.54766 分，剩余约 **¥981.87**（含当日其他调用）。未调用图像模型。

## 2026-12-19 福州海关完整投标走查

使用文本模型 `glm-5.4` 对指定原件和虚拟公司资料进行智能解析、商务字段分类、目录、写作与回填测试。两轮流程及修复验证共发出 88 次请求，另有两次短探测。复用相同输入的已保存回复不计入请求次数。网关累计用量从 1887.83986 分增至 2345.16734 分，期间差额约 ¥4.57，可能包含同一 Key 的其他调用。总额度约 ¥1,000，剩余约 **¥976.55**。未调用图像模型。

## 2026-12-19 福州海关响应与人员附件复测

文本模型 glm-5.4 共请求 3 次，两次技术响应起草和一次商务回填，合计输入 23,408、输出 7,187 tokens。网关当前累计用量 2384.01648 分，总额度约 ¥1,000，剩余约 **¥976.16**。人员附件在本地编排，未调用图像模型。

## 2026-12-19 福州海关商务条款和报价复测

文本模型 glm-5.4 共请求 4 次，含首次商务回复超过字段长度限制的请求。合计输入 34,204、输出 13,508 tokens。网关累计用量 2438.98694 分，总额度约 ¥1,000，剩余约 **¥975.61**。相同输入的本地重放未增加网关用量。

## 2026-12-19 福州海关企业资质与业绩复测

glm-5.4 实际请求商务回填 2 次，合计输入 15,286、输出 7,334 tokens。网关累计用量由 2438.98694 分增至 2471.7508 分，差额约 ¥0.33。总额度约 ¥1,000，剩余约 **¥975.28**。附件在本地匹配，未调用图像模型。

## 2026-12-19 福州海关智能终审复测

glm-5.4 实际请求 6 次，合计输入 75,271、输出 6,996 tokens。网关累计用量由 2471.7508 分增至 2551.55878 分，差额约 ¥0.80，总额度约 ¥1,000，剩余约 **¥974.48**。未调用图像模型。

## 2026-12-20 福州海关终审修复及评分复测

glm-5.4 实际请求 15 次，合计输入 42,965、输出 3,160 tokens。网关累计用量由 2551.55878 分增至 2594.47256 分，差额约 ¥0.43，总额度约 ¥1,000，剩余约 **¥974.06**。Word 检查在本地执行。
