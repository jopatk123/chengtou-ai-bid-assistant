import { STEP_STATUSES } from "@chengtou/contracts";
import { AlertOctagon, Download, Info, Plus, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { Badge, type Tone } from "../../components/Badge";
import { Button } from "../../components/Button";
import { Field, Input, SearchInput } from "../../components/Input";
import { Logo } from "../../components/Logo";
import { Notice } from "../../components/Notice";
import { Section } from "../../components/Panel";
import { Segmented } from "../../components/Tabs";
import { useAppearance, type AccentCandidate } from "../../stores/appearance";
import { NOT_AVAILABLE, STEP_STATUS_META } from "../shared/labels";
import { PageHeader } from "../shared/PageHeader";
import { AiMark } from "../workbench/AiMark";
import { SourceRef } from "../workbench/SourceRef";

const ACCENTS = [
  { value: "teal-indigo", label: "深靛青（由 Logo 推导）" },
  { value: "indigo", label: "标准靛蓝" },
] as const satisfies readonly { value: AccentCandidate; label: string }[];

const SURFACES = [
  ["bg-app", "窗口底色"],
  ["bg-surface", "面板"],
  ["bg-subtle", "表头 / 页头"],
  ["bg-muted", "悬停"],
  ["bg-emphasis", "强调底"],
] as const;

const TEXTS = [
  ["text-fg", "正文"],
  ["text-fg-muted", "次要"],
  ["text-fg-subtle", "辅助"],
  ["text-accent-text", "主色文字"],
] as const;

const TONES: [Tone, string][] = [
  ["neutral", "未开始"],
  ["running", "进行中"],
  ["pending", "待确认"],
  ["done", "已完成"],
  ["stale", "待复核"],
  ["failed", "失败"],
  ["accent", "主色"],
];

const TYPE_SCALE = [
  ["text-2xl", "23 / 页面主标题"],
  ["text-xl", "19 / 页面标题"],
  ["text-lg", "16 / 区块标题"],
  ["text-md", "14 / 正文阅读"],
  ["text-base", "13 / 界面默认"],
  ["text-sm", "12.5 / 表格与列表"],
  ["text-xs", "11.5 / 辅助说明"],
  ["text-2xs", "10.5 / 标签与块号"],
] as const;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] items-start gap-4 border-b border-line py-3 last:border-b-0">
      <span className="pt-1 text-xs text-fg-subtle">{label}</span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function GalleryPage() {
  const accent = useAppearance((state) => state.accent);
  const setAccent = useAppearance((state) => state.setAccent);
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="设计规范"
        description="仅在开发与演示模式可见。所有颜色来自 styles.css 的设计令牌，切换主题或主色不需要改组件。"
        actions={
          <Segmented
            label="主色候选"
            value={accent}
            options={ACCENTS}
            onChange={setAccent}
          />
        }
      />
      <div className="min-h-0 flex-1 overflow-auto p-6">
        <div className="mx-auto grid max-w-6xl gap-5">
          <Section title="品牌">
            <div className="flex items-end gap-10">
              <Logo variant="mark" className="size-12" />
              <Logo variant="horizontal" className="h-10 w-auto" />
              <Logo variant="vertical" className="h-28 w-auto" />
              <div className="flex items-center gap-2">
                <span className="size-10 rounded-md bg-brand" />
                <span className="font-mono text-xs text-fg-muted">
                  品牌青 #00A8B1
                </span>
              </div>
            </div>
          </Section>

          <Section title="色彩">
            <Row label="界面层级">
              {SURFACES.map(([cls, label]) => (
                <div key={cls} className="w-28">
                  <div
                    className={`h-12 rounded-md border border-line ${cls}`}
                  />
                  <div className="mt-1 text-xs text-fg-muted">{label}</div>
                </div>
              ))}
            </Row>
            <Row label="文字">
              {TEXTS.map(([cls, label]) => (
                <span key={cls} className={`text-lg font-semibold ${cls}`}>
                  {label}
                </span>
              ))}
            </Row>
            <Row label="主色">
              <div className="h-10 w-28 rounded-md bg-accent" />
              <div className="h-10 w-28 rounded-md bg-accent-hover" />
              <div className="h-10 w-28 rounded-md border border-line bg-accent-soft" />
            </Row>
            <Row label="状态色">
              {TONES.map(([tone, label]) => (
                <Badge key={tone} tone={tone} dot>
                  {label}
                </Badge>
              ))}
            </Row>
          </Section>

          <Section title="字号">
            {TYPE_SCALE.map(([cls, label]) => (
              <Row key={cls} label={label}>
                <span className={`${cls} text-fg`}>
                  福州市城区智慧路灯运维服务项目 · 技术评分 60 分
                </span>
              </Row>
            ))}
          </Section>

          <Section title="控件">
            <Row label="按钮">
              <Button variant="primary" icon={Plus}>
                新建项目
              </Button>
              <Button icon={Download}>导出草稿</Button>
              <Button variant="ghost">取消</Button>
              <Button variant="danger">移入回收站</Button>
              <Button variant="primary" unavailable={NOT_AVAILABLE}>
                尚未开放
              </Button>
              <Button size="sm">小号按钮</Button>
            </Row>
            <Row label="输入">
              <div className="grid w-full max-w-xl grid-cols-2 gap-3">
                <Field label="项目名称" hint="辅助说明文字">
                  <Input placeholder="请输入项目名称" />
                </Field>
                <Field label="搜索">
                  <SearchInput placeholder="搜索章节" />
                </Field>
              </div>
            </Row>
            <Row label="分段选择">
              <Segmented
                label="示例"
                value="active"
                options={[
                  { value: "active", label: "进行中" },
                  { value: "archived", label: "已归档" },
                  { value: "all", label: "全部" },
                ]}
                onChange={() => undefined}
              />
            </Row>
            <Row label="步骤状态">
              {STEP_STATUSES.map((status) => (
                <Badge key={status} tone={STEP_STATUS_META[status].tone} dot>
                  {STEP_STATUS_META[status].label}
                </Badge>
              ))}
            </Row>
          </Section>

          <Section title="业务元素">
            <Row label="原文出处">
              <SourceRef
                target={{
                  fileId: "demo",
                  ordinal: 124,
                  label: "招标文件 · 块 124",
                }}
              />
              <span className="text-xs text-fg-subtle">
                点击后在参考区定位并高亮原文块
              </span>
            </Row>
            <Row label="AI 标记">
              <AiMark
                provenance={{
                  taskName: "招标解析：技术评分要求",
                  model: "deepseek-flash",
                  createdAt: "2026-12-07T09:46:00+08:00",
                  materials: ["招标文件（第一标段工作副本）"],
                }}
              />
              <Sparkles className="size-3.5 text-pending-fg" />
            </Row>
            <Row label="提示">
              <div className="grid w-full gap-2">
                <Notice tone="info" icon={Info}>
                  当前为界面预览，可以填写表单，但还不能创建项目。
                </Notice>
                <Notice tone="stale" icon={AlertOctagon} title="待复核">
                  事实「故障响应时限」已变更，本节需要确认或重写。
                </Notice>
                <Notice tone="failed" icon={AlertOctagon} title="解析执行失败">
                  模型输出未通过 schema 校验。
                </Notice>
              </div>
            </Row>
          </Section>
        </div>
      </div>
    </div>
  );
}
