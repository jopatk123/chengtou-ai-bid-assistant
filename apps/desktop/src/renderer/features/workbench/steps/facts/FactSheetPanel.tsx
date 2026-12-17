import {
  factNeedsVerification,
  factPendingReview,
  hasFactValue,
  type FactMissingStrategy,
  type FactSheet,
  type FactSourceKind,
  type FactSourceRef,
  type FactValueStrategy,
  type SaveFactSheetRequest,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Field, Input } from "../../../../components/Input";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import {
  factReferencesOptions,
  factSheetOptions,
} from "../../../../queries/factSheet";
import { useNavigation } from "../../../../stores/navigation";
import {
  FACT_SOURCE_META,
  MISSING_STRATEGY_META,
} from "../../../shared/labels";

import { FactReview } from "./FactReview";
import { FactImport } from "./FactImport";

const TEXTAREA =
  "w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-sm text-fg";
const SELECT =
  "w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-sm text-fg";

const SOURCE_KINDS = Object.keys(FACT_SOURCE_META) as FactSourceKind[];
const MISSING_STRATEGIES = Object.keys(
  MISSING_STRATEGY_META,
) as FactMissingStrategy[];
const VALUE_STRATEGIES: { value: FactValueStrategy; label: string }[] = [
  { value: "inherit", label: "沿用项目默认" },
  ...MISSING_STRATEGIES.map((value) => ({
    value,
    label: MISSING_STRATEGY_META[value].label,
  })),
];

const STATUS_META = {
  draft: { label: "待确认", tone: "pending" },
  confirmed: { label: "已确认", tone: "done" },
  stale: { label: "待复核", tone: "stale" },
} as const;

type DraftItem = {
  id: string;
  groupId: string;
  label: string;
  value: string;
  valueStrategy: FactValueStrategy;
  sourceKind: FactSourceKind;
  sourceNote: string;
  sourceBlock?: FactSourceRef["block"];
};

type DraftGroup = { id: string; title: string };

type Draft = {
  version: number;
  defaultStrategy: FactMissingStrategy;
  groups: DraftGroup[];
  items: DraftItem[];
};

function toDraft(sheet: FactSheet): Draft {
  return {
    version: sheet.version,
    defaultStrategy: sheet.defaultStrategy,
    groups: sheet.groups.map(({ id, title }) => ({ id, title })),
    items: sheet.items.map((item) => ({
      id: item.id,
      groupId: item.groupId,
      label: item.label,
      value: item.value ?? "",
      valueStrategy: item.valueStrategy,
      sourceKind: item.sourceKind,
      sourceNote: item.sourceRef.note ?? "",
      sourceBlock: item.sourceRef.block,
    })),
  };
}

function toRequest(
  draft: Draft,
  expectedVersion: number,
): SaveFactSheetRequest {
  return {
    expectedVersion,
    defaultStrategy: draft.defaultStrategy,
    groups: draft.groups.map(({ id, title }) => ({ id, title })),
    items: draft.items.map((item) => ({
      id: item.id,
      groupId: item.groupId,
      label: item.label,
      value: item.value,
      valueStrategy: item.valueStrategy,
      sourceKind: item.sourceKind,
      sourceRef: {
        ...(item.sourceNote.trim() && { note: item.sourceNote.trim() }),
        ...(item.sourceBlock && { block: item.sourceBlock }),
      },
    })),
  };
}

/** 事实表（M1-04-05）：分组、条目、来源、确认与 AI 补全核实。 */
export function FactSheetPanel({ projectId }: { projectId: string }) {
  const client = useQueryClient();
  const options = factSheetOptions(projectId);
  const query = useQuery(options);
  const referencesOptions = factReferencesOptions(projectId);
  const references = useQuery(referencesOptions);
  const navigate = useNavigation((state) => state.navigate);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const sheet = query.data;
  const current = draft ?? (sheet ? toDraft(sheet) : null);
  const dirty = draft !== null;
  const savedItems = new Map(
    (sheet?.items ?? []).map((item) => [item.id, item] as const),
  );

  const save = useMutation({
    mutationFn: (request: SaveFactSheetRequest) =>
      window.projects.saveFactSheet(projectId, request),
    onSuccess: (result) => {
      client.setQueryData(options.queryKey, result.sheet);
      if (result.status === "saved") {
        void client.invalidateQueries({ queryKey: ["projects"] });
        setDraft(null);
        void client.invalidateQueries({ queryKey: ["workbench", projectId] });
      }
    },
  });
  const confirm = useMutation({
    mutationFn: (expectedVersion: number) =>
      window.projects.confirmFactSheet(projectId, { expectedVersion }),
    onSuccess: (result) => {
      client.setQueryData(options.queryKey, result.sheet);
      void client.invalidateQueries({ queryKey: ["projects"] });
      void client.invalidateQueries({ queryKey: ["workbench", projectId] });
    },
  });
  const verify = useMutation({
    mutationFn: (itemId: string) =>
      window.projects.verifyFactItems(projectId, {
        expectedVersion: sheet?.version ?? 0,
        itemIds: [itemId],
      }),
    onSuccess: (result) => {
      client.setQueryData(options.queryKey, result.sheet);
      // 核实后引用它的正文转为待复核，引用列表的待复核标记随之变化。
      void client.invalidateQueries({ queryKey: ["workbench", projectId] });
      void client.invalidateQueries({ queryKey: ["projects"] });
    },
  });

  const update = (next: Draft) => setDraft(next);
  const pending = sheet?.items.some((item) =>
    factPendingReview(item, sheet.defaultStrategy),
  );
  const confirmed =
    !!sheet &&
    !sheet.needsReview &&
    sheet.version > 0 &&
    sheet.confirmedVersion === sheet.version;

  return (
    <Section
      title="事实表"
      description={
        advanced
          ? "编辑后请保存事实表，并重新确认。"
          : "修改取值后离开输入框即保存草稿。缺项及未核实的 AI 值不会用于写作。"
      }
      actions={
        <div className="flex items-center gap-2">
          {sheet && !dirty && confirmed && (
            <Badge tone="done">
              V{sheet.version} 已确认{pending && !advanced ? " · 仍有待办" : ""}
            </Badge>
          )}
          {sheet && !dirty && sheet.needsReview && (
            <Badge tone="stale">V{sheet.version} 待重新确认</Badge>
          )}
          <Button
            size="sm"
            disabled={dirty || save.isPending}
            onClick={() => setAdvanced(!advanced)}
          >
            {advanced ? "返回核对" : "更多操作"}
          </Button>
          {(advanced || dirty) && (
            <Button
              size="sm"
              disabled={
                !dirty ||
                !sheet ||
                save.isPending ||
                current?.version !== sheet.version
              }
              onClick={() => {
                if (current && sheet)
                  save.mutate(toRequest(current, current.version));
              }}
            >
              {save.isPending ? "正在保存…" : "保存事实表"}
            </Button>
          )}
          {!advanced && (confirmed || sheet?.items.length === 0) ? (
            <Button
              variant="primary"
              size="sm"
              disabled={dirty || save.isPending || verify.isPending}
              onClick={() =>
                navigate({ name: "workbench", projectId, step: "writing" })
              }
            >
              进入写作与回填
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              disabled={
                dirty ||
                !sheet ||
                sheet.items.length === 0 ||
                confirmed ||
                save.isPending ||
                verify.isPending ||
                confirm.isPending
              }
              onClick={() => {
                if (sheet)
                  confirm.mutate(sheet.version, {
                    onSuccess: (result) => {
                      if (
                        !advanced &&
                        result.status === "confirmed" &&
                        !pending
                      )
                        navigate({
                          name: "workbench",
                          projectId,
                          step: "writing",
                        });
                    },
                  });
              }}
            >
              {confirm.isPending
                ? "正在确认…"
                : advanced || pending
                  ? "确认事实"
                  : "确认并进入写作"}
            </Button>
          )}
        </div>
      }
    >
      {query.isError ? (
        <p role="alert">无法读取事实表，请重试。</p>
      ) : !current || !sheet ? (
        <p role="status">正在读取事实表…</p>
      ) : (
        <div className="space-y-4">
          {sheet.needsReview && !dirty && (
            <Notice tone="stale" icon={TriangleAlert} title="事实表需重新确认">
              <p>
                上次确认的是 V{sheet.confirmedVersion}
                {sheet.confirmedAt
                  ? `（${formatDateTime(sheet.confirmedAt)}）`
                  : ""}
                ，当前为 V{sheet.version}。重新确认前，写作不引用本次修改。
              </p>
            </Notice>
          )}
          {((dirty && current.version !== sheet.version) ||
            confirm.data?.status === "conflict") && (
            <Notice tone="stale" icon={TriangleAlert} title="事实表已被更新">
              <p className="mb-2">
                当前版本为 V{sheet.version}
                ，本页修改仍保留。请复制需要保留的修改后重新读取，避免覆盖新内容。
              </p>
              <Button
                size="sm"
                onClick={() => {
                  setDraft(null);
                  save.reset();
                  confirm.reset();
                  void query.refetch();
                }}
              >
                放弃修改并重新读取
              </Button>
            </Notice>
          )}
          {verify.data?.status === "conflict" && (
            <Notice tone="stale" icon={TriangleAlert} title="事实表已被更新">
              <p>
                已按最新版本 V{sheet.version}
                重新读取，补全值尚未核实，请再次核实。
              </p>
            </Notice>
          )}
          {!advanced ? (
            <FactReview
              sheet={sheet}
              busy={
                save.isPending || confirm.isPending || verify.isPending || dirty
              }
              verify={(id) => verify.mutate(id)}
              change={(item, value, omit) => {
                const next = {
                  ...current,
                  items: current.items.map((row) =>
                    row.id !== item.id
                      ? row
                      : {
                          ...row,
                          value,
                          valueStrategy: omit
                            ? ("omit" as const)
                            : row.valueStrategy === "omit"
                              ? ("inherit" as const)
                              : row.valueStrategy,
                          ...(omit
                            ? {}
                            : {
                                sourceKind: "user" as const,
                                sourceNote: (
                                  "人工修订 · " +
                                  row.sourceNote.replace(/^人工修订 · /u, "")
                                ).slice(0, 200),
                              }),
                        },
                  ),
                };
                setDraft(next);
                save.mutate(toRequest(next, next.version));
              }}
            />
          ) : (
            <fieldset
              disabled={save.isPending || confirm.isPending || verify.isPending}
              className="space-y-4"
            >
              <FactImport
                existing={current.items}
                groups={current.groups.length}
                disabled={
                  save.isPending || confirm.isPending || verify.isPending
                }
                onAdd={(title, items) => {
                  const groupId = crypto.randomUUID();
                  update({
                    ...current,
                    groups: [...current.groups, { id: groupId, title }],
                    items: [
                      ...current.items,
                      ...items.map(
                        ({ label, value, sourceNote }): DraftItem => ({
                          id: crypto.randomUUID(),
                          groupId,
                          label,
                          value,
                          sourceNote,
                          sourceKind: "user",
                          valueStrategy: "inherit",
                        }),
                      ),
                    ],
                  });
                }}
              />
              <Field label="缺值方式（项目默认）">
                <select
                  className={SELECT}
                  value={current.defaultStrategy}
                  onChange={(event) =>
                    update({
                      ...current,
                      defaultStrategy: event.target
                        .value as FactMissingStrategy,
                    })
                  }
                >
                  {MISSING_STRATEGIES.filter(
                    (v) => v !== "fabricate" || current.defaultStrategy === v,
                  ).map((value) => (
                    <option key={value} value={value}>
                      {MISSING_STRATEGY_META[value].label}
                    </option>
                  ))}
                </select>
              </Field>

              {current.groups.map((group) => (
                <section
                  key={group.id}
                  aria-label={group.title || "未命名分组"}
                  className="rounded-md border border-line"
                >
                  <header className="flex items-end gap-2 border-b border-line bg-subtle p-3">
                    <div className="min-w-0 flex-1">
                      <Field label="分组标题">
                        <Input
                          value={group.title}
                          onChange={(event) =>
                            update({
                              ...current,
                              groups: current.groups.map((candidate) =>
                                candidate.id === group.id
                                  ? { ...candidate, title: event.target.value }
                                  : candidate,
                              ),
                            })
                          }
                        />
                      </Field>
                    </div>
                    <Button
                      size="sm"
                      onClick={() =>
                        update({
                          ...current,
                          items: [
                            ...current.items,
                            {
                              id: crypto.randomUUID(),
                              groupId: group.id,
                              label: "",
                              value: "",
                              valueStrategy: "inherit",
                              sourceKind: "user",
                              sourceNote: "",
                            },
                          ],
                        })
                      }
                    >
                      新增条目
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        update({
                          ...current,
                          groups: current.groups.filter(
                            (candidate) => candidate.id !== group.id,
                          ),
                          items: current.items.filter(
                            (item) => item.groupId !== group.id,
                          ),
                        })
                      }
                    >
                      删除分组
                    </Button>
                  </header>
                  <ul>
                    {current.items
                      .filter((item) => item.groupId === group.id)
                      .map((item) => {
                        const saved = savedItems.get(item.id);
                        const status = saved?.status;
                        const itemReferences = references.data?.[item.id] ?? [];
                        const needsVerification =
                          item.sourceKind === "ai" &&
                          hasFactValue(item.value) &&
                          (!saved || factNeedsVerification(saved));
                        return (
                          <li
                            key={item.id}
                            className="space-y-2 border-t border-line p-3 first:border-t-0"
                          >
                            <div className="grid gap-2 md:grid-cols-2">
                              <Field label="事实名">
                                <Input
                                  value={item.label}
                                  onChange={(event) =>
                                    update({
                                      ...current,
                                      items: current.items.map((candidate) =>
                                        candidate.id === item.id
                                          ? {
                                              ...candidate,
                                              label: event.target.value,
                                            }
                                          : candidate,
                                      ),
                                    })
                                  }
                                />
                              </Field>
                              <Field label="缺值方式">
                                <select
                                  className={SELECT}
                                  value={item.valueStrategy}
                                  onChange={(event) =>
                                    update({
                                      ...current,
                                      items: current.items.map((candidate) =>
                                        candidate.id === item.id
                                          ? {
                                              ...candidate,
                                              valueStrategy: event.target
                                                .value as FactValueStrategy,
                                            }
                                          : candidate,
                                      ),
                                    })
                                  }
                                >
                                  {VALUE_STRATEGIES.filter(
                                    (v) =>
                                      v.value !== "fabricate" ||
                                      item.valueStrategy === v.value,
                                  ).map(({ value, label }) => (
                                    <option key={value} value={value}>
                                      {label}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                            </div>
                            <Field
                              label="统一口径"
                              hint={item.value.trim() ? undefined : "当前缺值"}
                            >
                              <textarea
                                className={TEXTAREA}
                                rows={2}
                                value={item.value}
                                onChange={(event) =>
                                  update({
                                    ...current,
                                    items: current.items.map((candidate) =>
                                      candidate.id === item.id
                                        ? {
                                            ...candidate,
                                            value: event.target.value,
                                          }
                                        : candidate,
                                    ),
                                  })
                                }
                              />
                            </Field>
                            <div className="grid gap-2 md:grid-cols-2">
                              <Field label="来源类型">
                                <select
                                  className={SELECT}
                                  value={item.sourceKind}
                                  onChange={(event) =>
                                    update({
                                      ...current,
                                      items: current.items.map((candidate) =>
                                        candidate.id === item.id
                                          ? {
                                              ...candidate,
                                              sourceKind: event.target
                                                .value as FactSourceKind,
                                            }
                                          : candidate,
                                      ),
                                    })
                                  }
                                >
                                  {SOURCE_KINDS.map((value) => (
                                    <option key={value} value={value}>
                                      {FACT_SOURCE_META[value].label}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                              <Field
                                label="来源说明"
                                hint={
                                  item.sourceBlock
                                    ? "保留原文定位，保存时一并保留"
                                    : undefined
                                }
                              >
                                <Input
                                  value={item.sourceNote}
                                  onChange={(event) =>
                                    update({
                                      ...current,
                                      items: current.items.map((candidate) =>
                                        candidate.id === item.id
                                          ? {
                                              ...candidate,
                                              sourceNote: event.target.value,
                                            }
                                          : candidate,
                                      ),
                                    })
                                  }
                                />
                              </Field>
                            </div>
                            <div className="flex items-center gap-2">
                              {!dirty && status && (
                                <Badge tone={STATUS_META[status].tone}>
                                  {STATUS_META[status].label}
                                </Badge>
                              )}
                              {item.sourceKind === "ai" &&
                                hasFactValue(item.value) && (
                                  <Badge
                                    tone={needsVerification ? "stale" : "done"}
                                  >
                                    {needsVerification
                                      ? "AI 补全，待核实"
                                      : "AI 补全，已核实"}
                                  </Badge>
                                )}
                              {!dirty && needsVerification && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={verify.isPending}
                                  onClick={() => verify.mutate(item.id)}
                                >
                                  核实补全值
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                className="ml-auto"
                                onClick={() =>
                                  update({
                                    ...current,
                                    items: current.items.filter(
                                      (candidate) => candidate.id !== item.id,
                                    ),
                                  })
                                }
                              >
                                删除条目
                              </Button>
                            </div>
                            {!dirty && (
                              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                                <span>引用章节</span>
                                {needsVerification &&
                                  itemReferences.length > 0 && (
                                    <Badge tone="stale">
                                      引用了未核实的补全值
                                    </Badge>
                                  )}
                                {itemReferences.length === 0 ? (
                                  <span>暂无已采用正文引用</span>
                                ) : (
                                  itemReferences.map((reference) => (
                                    <Button
                                      key={reference.chapterId}
                                      size="sm"
                                      variant="ghost"
                                      onClick={() =>
                                        navigate({
                                          name: "workbench",
                                          projectId,
                                          step: "writing",
                                          chapterId: reference.chapterId,
                                        })
                                      }
                                    >
                                      {reference.chapterLabel ??
                                        "已移出目录的小节"}
                                      {reference.needsReview
                                        ? "（待复核）"
                                        : ""}
                                    </Button>
                                  ))
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                  </ul>
                </section>
              ))}

              <Button
                size="sm"
                onClick={() =>
                  update({
                    ...current,
                    groups: [
                      ...current.groups,
                      { id: crypto.randomUUID(), title: "" },
                    ],
                  })
                }
              >
                新增分组
              </Button>
            </fieldset>
          )}
          {save.isError && (
            <p role="alert" className="text-stale-fg">
              {save.error instanceof Error
                ? save.error.message
                : "事实表未保存，请重试。"}
            </p>
          )}
          {confirm.isError && (
            <p role="alert" className="text-stale-fg">
              {confirm.error instanceof Error
                ? confirm.error.message
                : "事实表未确认，请重试。"}
            </p>
          )}
          {verify.isError && (
            <p role="alert" className="text-stale-fg">
              {verify.error instanceof Error
                ? verify.error.message
                : "补全值未核实，请重试。"}
            </p>
          )}
        </div>
      )}
    </Section>
  );
}
