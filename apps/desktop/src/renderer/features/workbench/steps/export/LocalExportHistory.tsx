import {
  MAX_DRAFT_EXPORT_HISTORY,
  type DraftExportFileSummary,
} from "@chengtou/contracts";
import { useMutation } from "@tanstack/react-query";
import {
  ExternalLink,
  FolderOpen,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { formatDateTime, formatNumber } from "../../../../lib/format";

const fileProblem = {
  missing: "归档文件已移走或删除",
  changed: "归档文件与保存记录不一致",
  unreadable: "暂时无法读取归档文件",
};

function resultStats(record: DraftExportFileSummary) {
  return [
    record.words !== null && `${formatNumber(record.words)} 字`,
    record.placeholders !== null && `待填写 ${record.placeholders} 处`,
    record.pageStatus === "pending_update" ? "页码待更新域" : "页数未核实",
  ]
    .filter(Boolean)
    .map((item) => " · " + item)
    .join("");
}

type Actions = { projectId: string; onError: () => void };

function OpenExport({
  projectId,
  record,
  onError,
  latest,
}: Actions & { record: DraftExportFileSummary; latest?: boolean }) {
  const open = useMutation({
    mutationFn: () =>
      window.projects.openDraftExport(projectId, record.id, record.mode),
    onError,
  });
  return (
    <>
      <Button
        variant={latest && record.isCurrent ? "primary" : "secondary"}
        size={latest ? "md" : "sm"}
        icon={latest ? ExternalLink : undefined}
        aria-label={latest ? undefined : `打开 ${record.fileName}`}
        disabled={open.isPending}
        onClick={() => open.mutate()}
      >
        {latest ? "打开文件" : "打开"}
      </Button>
      {(open.isError || open.data?.status === "open_failed") && (
        <p role="alert" className="mt-2 text-stale-fg">
          {open.isError
            ? "无法定位原导出件，请重新预检。"
            : "系统默认程序无法打开该文件，请到项目导出目录手动打开。"}
        </p>
      )}
    </>
  );
}

export function LocalExportHistory({
  projectId,
  history,
  preferredMode,
  onError,
}: Actions & {
  preferredMode?: DraftExportFileSummary["mode"];
  history: DraftExportFileSummary[];
}) {
  const latest =
    history.find(
      (r) =>
        r.isCurrent &&
        r.fileStatus === "verified" &&
        r.mode === (preferredMode ?? "final"),
    ) ??
    history.find((r) => r.isCurrent && r.fileStatus === "verified") ??
    history[0];
  const reveal = useMutation({
    mutationFn: (record: DraftExportFileSummary) =>
      window.projects.revealDraftExport(projectId, record.id, record.mode),
    onError,
  });
  return (
    <>
      <Section
        title={latest.mode === "final" ? "Word 定稿" : "Word 草稿"}
        description={
          latest.isCurrent
            ? "来自当前版本 · 可直接编辑保存，外部修改不会同步回项目"
            : "历史版本 · 不代表当前正文"
        }
      >
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="selectable break-all font-medium text-fg">
              {latest.deliveryName}
            </p>
            {latest.style && (
              <p className="mt-1 text-xs text-fg-muted">
                {latest.style.name} · 版本 {latest.style.version}
              </p>
            )}
            <p className="mt-1 text-xs text-fg-muted">
              {formatDateTime(latest.publishedAt)} 保存
              {resultStats(latest)}
            </p>
            {latest.words !== null && (
              <details className="mt-1 text-xs text-fg-subtle">
                <summary className="cursor-pointer">归档与字数统计说明</summary>
                <span className="block">{latest.fileName}</span>
                字数按导出时的文档统计，含标题和说明，不计标点、页眉页脚和域结果，可能与
                WPS 显示不同。
              </details>
            )}
          </div>
          {latest.fileStatus === "verified" ? (
            <div className="flex flex-wrap gap-2">
              <WordCheck
                key={"check" + latest.fileName}
                projectId={projectId}
                record={latest}
              />
              <OpenExport
                key={latest.fileName}
                record={latest}
                projectId={projectId}
                onError={onError}
                latest
              />
              <Button
                icon={FolderOpen}
                disabled={reveal.isPending}
                onClick={() => reveal.mutate(latest)}
              >
                在文件夹中显示
              </Button>
            </div>
          ) : (
            <Notice
              tone="stale"
              icon={TriangleAlert}
              title={fileProblem[latest.fileStatus]}
            >
              {latest.fileStatus === "unreadable"
                ? "请检查文件权限或占用情况后重新预检。"
                : latest.fileStatus === "changed"
                  ? "请将改动过的文件改名或移走，再重新预检并导出。归档文件不会被覆盖。"
                  : "重新导出可恢复当前版本的文件。"}
            </Notice>
          )}
        </div>
        {reveal.isError && reveal.variables.fileName === latest.fileName && (
          <p role="alert" className="mt-2 text-stale-fg">
            无法定位原导出件，请重新预检。
          </p>
        )}
        {latest.pageStatus === "pending_update" &&
          latest.fileStatus === "verified" && (
            <Notice
              tone="info"
              icon={RefreshCw}
              title="页码待更新域：需在 WPS 更新域并核对"
              className="mt-3"
            >
              <details>
                <summary className="cursor-pointer">查看操作方法</summary>
                <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                  <li>
                    打开导出件，菜单「编辑 → 全选」后按 F9（Mac 上 F9
                    若被系统占用， 请按 fn+F9）。
                  </li>
                  <li>
                    如弹出「更新目录」对话框，选「更新整个目录」。确认目录和正文起始页均已显示页码。
                  </li>
                  <li>
                    目录也可单独用「引用 →
                    更新目录」更新；正文起始页的页码引用要按 F9 才会更新。
                  </li>
                  <li>
                    核对目录与正文页码。交付件可直接保存，系统单独保留原件。
                  </li>
                </ol>
              </details>
            </Notice>
          )}
      </Section>
      <details>
        <summary className="cursor-pointer text-sm">
          导出历史 · {history.length} 条
        </summary>
        <Section
          title="导出记录"
          description={`最近 ${MAX_DRAFT_EXPORT_HISTORY} 条，新的在前。同一快照的草稿与定稿各留一条。`}
        >
          <ul
            aria-label="导出记录"
            className="divide-y divide-line rounded-md border border-line"
          >
            {history.map((record) => (
              <li key={record.mode + record.id} className="space-y-1 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={record.mode === "final" ? "done" : "neutral"}>
                    {record.mode === "final" ? "定稿" : "草稿"}
                  </Badge>
                  <span className="selectable break-all text-sm font-medium text-fg">
                    {record.fileName}
                  </span>
                  <Badge tone={record.isCurrent ? "done" : "stale"}>
                    {record.isCurrent ? "当前正文" : "历史版本"}
                  </Badge>
                </div>
                <p className="text-xs text-fg-muted">
                  {formatDateTime(record.publishedAt)} 保存
                  {record.style &&
                    ` · ${record.style.name} 版本 ${record.style.version}`}
                  {resultStats(record)}
                </p>
                {record.fileStatus === "verified" ? (
                  <OpenExport
                    record={record}
                    projectId={projectId}
                    onError={onError}
                  />
                ) : (
                  <p className="text-xs text-stale-fg">
                    {fileProblem[record.fileStatus]}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Section>
      </details>
    </>
  );
}

function WordCheck({
  projectId,
  record,
}: {
  projectId: string;
  record: DraftExportFileSummary;
}) {
  const check = useMutation({
    mutationFn: () =>
      window.projects.checkWordQuality(projectId, record.id, record.mode),
  });
  const r = check.data;
  return (
    <>
      <Button disabled={check.isPending} onClick={() => check.mutate()}>
        {check.isPending ? "正在检查归档件…" : "检查 Word 成品"}
      </Button>
      {check.isError && (
        <p role="alert">归档件读取或解析失败，请刷新预检并核对文件。</p>
      )}
      {r && (
        <div className="order-last w-full space-y-1 text-sm" role="status">
          <p>
            归档件 · {r.tables} 张表 · {r.images} 处插图
            {r.pages !== null && " · LibreOffice 试排 " + r.pages + " 页"}
          </p>
          {r.issues.map((t) => (
            <p key={t}>{t}</p>
          ))}
          <p className="text-fg-muted">
            不含另存或手动修改内容。最终分页请在目标办公软件中核对。
          </p>
        </div>
      )}
    </>
  );
}
