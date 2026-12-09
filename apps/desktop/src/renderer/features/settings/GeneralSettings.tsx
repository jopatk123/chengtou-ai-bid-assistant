import { Check } from "lucide-react";
import { Fragment } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { cn } from "../../lib/cn";
import { formatDateTime, formatNumber } from "../../lib/format";
import type {
  ConfigFileState,
  GenerationDefaults,
  ParseMode,
  ParsingSettings,
  RuntimeLimits,
  TablePreference,
} from "../../queries/settings";
import {
  GENERATION_META,
  MISSING_STRATEGY_META,
  notYet,
} from "../shared/labels";
import { Mono, SettingRow } from "./SettingRow";

const TABLE_PREFERENCE_LABEL: Record<TablePreference, string> = {
  few: "少用表格，以段落为主",
  balanced: "适中，参数与清单用表格",
  many: "多用表格，便于评审对照",
};

export function LimitsRows({ limits }: { limits: RuntimeLimits }) {
  return (
    <>
      <SettingRow label="单节写作并发" hint="同时生成的章节数">
        {limits.writingConcurrency}
      </SettingRow>
      <SettingRow label="解析与计划并发" hint="招标分析、写作计划等">
        {limits.planningConcurrency}
      </SettingRow>
      <SettingRow label="图像并发" hint="同时生成的图片数">
        {limits.imageConcurrency}
      </SettingRow>
      <SettingRow label="请求超时">{limits.requestTimeoutSec} 秒</SettingRow>
      <SettingRow label="最大重试次数" hint="上游限流时按退避重试">
        {limits.maxRetries} 次
      </SettingRow>
    </>
  );
}

const PARSE_OPTIONS: {
  value: ParseMode;
  label: string;
  description: string;
  milestone?: string;
}[] = [
  {
    value: "local",
    label: "本地解析",
    description: "在本机解析 DOCX、PDF 文本层，文件不离开本机",
  },
  {
    value: "mineru",
    label: "MinerU",
    description: "版面复杂或扫描件时使用远程解析服务",
    milestone: "M3",
  },
];

export function ParsingRows({ parsing }: { parsing: ParsingSettings }) {
  return (
    <>
      <SettingRow label="解析方式" hint="导入招标文件时按此执行">
        <div className="grid grid-cols-2 gap-2">
          {PARSE_OPTIONS.map((option) => {
            const selected = option.value === parsing.mode;
            return (
              <div
                key={option.value}
                className={cn(
                  "rounded-md border px-3 py-2",
                  selected
                    ? "border-accent bg-accent-soft"
                    : "border-line bg-subtle",
                  option.milestone && "opacity-60",
                )}
              >
                <div className="flex items-center gap-1.5 font-medium">
                  {option.label}
                  {selected && (
                    <Check
                      className="size-3.5 text-accent-text"
                      strokeWidth={2.25}
                    />
                  )}
                  {option.milestone && (
                    <Badge outline className="ml-auto">
                      {option.milestone}
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-fg-subtle">
                  {option.description}
                </p>
              </div>
            );
          })}
        </div>
      </SettingRow>
      <SettingRow label="OCR 组件路径" hint="扫描件识别，计划于 M3 支持">
        {parsing.ocrPath ? (
          <Mono>{parsing.ocrPath}</Mono>
        ) : (
          <span className="text-fg-subtle">未配置</span>
        )}
      </SettingRow>
    </>
  );
}

export function DefaultsRows({ defaults }: { defaults: GenerationDefaults }) {
  const missing = MISSING_STRATEGY_META[defaults.missingStrategy];
  return (
    <>
      <SettingRow label="全文目标字数">
        {formatNumber(defaults.totalWords)} 字
      </SettingRow>
      <SettingRow label="单节目标字数" hint="目录未指定字数时使用">
        {formatNumber(defaults.sectionWords)} 字
      </SettingRow>
      <SettingRow label="配图比例" hint="按比例和布局配额分配配图名额">
        约 {Math.round(defaults.figureRatio * 100)}% 的小节配图
      </SettingRow>
      <SettingRow label="配图方式" hint="关闭的方式不进入提示词">
        <div className="flex flex-wrap gap-1.5">
          {defaults.figureMethods.map((method) => {
            const { icon: Icon, label } = GENERATION_META[method];
            return (
              <Badge key={method} tone="accent">
                <Icon className="size-3" strokeWidth={2} />
                {label}
              </Badge>
            );
          })}
          <Badge outline>HTML 信息图 · M3</Badge>
        </div>
      </SettingRow>
      <SettingRow label="表格倾向">
        {TABLE_PREFERENCE_LABEL[defaults.tablePreference]}
      </SettingRow>
      <SettingRow label="缺值方式" hint="项目事实缺失时的默认处理">
        {missing.label}
        <span className="ml-2 text-xs text-fg-subtle">
          {missing.description}
        </span>
      </SettingRow>
      <SettingRow label="默认样式模板">{defaults.styleTemplate}</SettingRow>
    </>
  );
}

export function ConfigFileRows({ file }: { file: ConfigFileState }) {
  return (
    <>
      <SettingRow label="文件位置" hint="含明文 API Key，不进项目">
        <PathText path={file.path} />
      </SettingRow>
      <SettingRow label="最近保存">{formatDateTime(file.savedAt)}</SettingRow>
      <SettingRow label="自动备份" hint="每次写入前备份上一次成功的配置">
        <div className="flex items-center gap-3">
          {file.backupAt ? (
            formatDateTime(file.backupAt)
          ) : (
            <span className="text-fg-subtle">暂无备份</span>
          )}
          <Button size="sm" unavailable={notYet("M1-00-05")}>
            从备份恢复
          </Button>
        </div>
      </SettingRow>
    </>
  );
}

/** 只在路径分隔符后折行，避免把文件名拆开。 */
function PathText({ path }: { path: string }) {
  const parts = path.split("/");
  return (
    <Mono>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 && (
            <>
              /<wbr />
            </>
          )}
        </Fragment>
      ))}
    </Mono>
  );
}
