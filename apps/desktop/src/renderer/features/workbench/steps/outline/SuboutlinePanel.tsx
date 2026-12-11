import type {
  OutlineSelectionConfirmation,
  SuboutlineEditNode,
  SuboutlineState,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "../../../../components/Button";
import { Field, Input } from "../../../../components/Input";
import { Section } from "../../../../components/Panel";
import { refreshOutlineSelection } from "../../../../queries/outlineSelection";
import { suggestSuboutline } from "./suboutline-suggestion";

export function SuboutlinePanel({
  projectId,
  confirmation,
  stale,
}: {
  projectId: string;
  confirmation: OutlineSelectionConfirmation;
  stale: boolean;
}) {
  const [selectedRoot, setSelectedRoot] = useState("");
  const [drafts, setDrafts] = useState<
    Record<string, SuboutlineEditNode[] | undefined>
  >({});
  const roots = confirmation.snapshot.chapters;
  const root = roots.find(({ id }) => id === selectedRoot) ?? roots[0];
  const queryKey = ["suboutline", projectId, root?.id, confirmation.id];
  const query = useQuery({
    queryKey,
    queryFn: () => window.projects.readSuboutline(projectId, root!.id),
    enabled: !!root,
    refetchOnMount: "always",
  });
  const draftKey = JSON.stringify([
    root?.id,
    query.data?.saved?.id,
    confirmation.id,
  ]);
  return (
    <Section
      title="二三级目录"
      description="选择一级章节，细化写作小节并确认。"
    >
      {root && (
        <div className="space-y-3">
          <Field label="所属一级章节">
            <select
              className="max-w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-fg"
              value={root.id}
              onChange={(event) => setSelectedRoot(event.target.value)}
            >
              {roots.map(({ id, title }) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
          </Field>
          {query.isPending ? (
            <p role="status">正在读取子目录…</p>
          ) : query.isError ? (
            <Button onClick={() => void query.refetch()}>重试读取子目录</Button>
          ) : (
            <SuboutlineForm
              key={draftKey}
              draft={drafts[draftKey]}
              onDraft={(nodes) =>
                setDrafts((current) => ({ ...current, [draftKey]: nodes }))
              }
              projectId={projectId}
              rootId={root.id}
              queryKey={queryKey}
              state={query.data}
              stale={stale || query.isFetching}
            />
          )}
        </div>
      )}
    </Section>
  );
}

function move<T>(values: T[], from: number, to: number): T[] {
  const result = [...values];
  const [value] = result.splice(from, 1);
  result.splice(to, 0, value);
  return result;
}

function SuboutlineForm({
  projectId,
  rootId,
  queryKey,
  state,
  stale,
  draft,
  onDraft,
}: {
  projectId: string;
  rootId: string;
  queryKey: readonly unknown[];
  state: SuboutlineState;
  stale: boolean;
  draft?: SuboutlineEditNode[];
  onDraft: (nodes?: SuboutlineEditNode[]) => void;
}) {
  const original = state.saved?.nodes ?? [];
  const nodes = draft ?? original;
  const setNodes = onDraft;
  const [target, setTarget] = useState(3200);
  const [perLeaf, setPerLeaf] = useState(800);
  const client = useQueryClient();
  const suggestion = suggestSuboutline(
    target,
    perLeaf,
    state.scoreTitles,
    original,
  );
  const changed = JSON.stringify(nodes) !== JSON.stringify(original);
  const editable =
    !stale && state.status === "ready" && !!state.outlineConfirmationId;
  const save = useMutation({
    mutationFn: () =>
      window.projects.confirmSuboutline(projectId, rootId, {
        outlineConfirmationId: state.outlineConfirmationId!,
        expectedSnapshotId: state.saved?.id ?? null,
        nodes,
      }),
    async onSuccess(result) {
      if (result.status !== "saved") return;
      onDraft();
      client.setQueryData(queryKey, result.state);
      await refreshOutlineSelection(client, projectId);
    },
  });
  const problem =
    save.data && save.data.status !== "saved" ? save.data.message : undefined;
  const count = nodes.reduce((sum, node) => sum + 1 + node.children.length, 0);
  const leaves = nodes.reduce(
    (sum, node) => sum + Math.max(1, node.children.length),
    0,
  );
  function update(
    index: number,
    edit: (node: SuboutlineEditNode) => SuboutlineEditNode,
  ) {
    setNodes(
      nodes.map((node, position) => (position === index ? edit(node) : node)),
    );
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editable) save.mutate();
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {state.needsReview && (
        <p role="status" className="text-sm text-stale-fg">
          旧子目录待复核，请核对后重新确认。
        </p>
      )}
      {state.status !== "ready" && (
        <p className="text-sm text-fg-muted">请先确认当前一级目录。</p>
      )}
      <fieldset disabled={!editable || save.isPending} className="space-y-3">
        <div className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Field label="本章目标字数">
            <Input
              type="number"
              min={1}
              value={target || ""}
              onChange={(event) => setTarget(Number(event.target.value))}
            />
          </Field>
          <Field label="每节目标字数">
            <Input
              type="number"
              min={1}
              value={perLeaf || ""}
              onChange={(event) => setPerLeaf(Number(event.target.value))}
            />
          </Field>
          <Button
            disabled={!suggestion}
            onClick={() => suggestion && setNodes(suggestion.nodes)}
          >
            生成字数建议
          </Button>
        </div>
        {suggestion ? (
          <p className="text-xs text-fg-muted">
            建议 {suggestion.leaves} 节，平均约{" "}
            {Math.round(target / suggestion.leaves)} 字。
          </p>
        ) : (
          <p className="text-xs text-stale-fg">
            请输入正整数字数，并将建议目录控制在 60 个节点内。
          </p>
        )}
        {nodes.length ? (
          <ol className="space-y-2">
            {nodes.map((node, index) => (
              <li
                key={node.id ?? index}
                className="rounded-lg border border-line p-3"
              >
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-48 flex-1">
                    <Field label={`二级标题 ${index + 1}`}>
                      <Input
                        required
                        maxLength={120}
                        value={node.title}
                        onChange={(event) =>
                          update(index, (item) => ({
                            ...item,
                            title: event.target.value,
                          }))
                        }
                      />
                    </Field>
                  </div>
                  <Button
                    size="sm"
                    disabled={!index}
                    onClick={() => setNodes(move(nodes, index, index - 1))}
                  >
                    上移
                  </Button>
                  <Button
                    size="sm"
                    disabled={index === nodes.length - 1}
                    onClick={() => setNodes(move(nodes, index, index + 1))}
                  >
                    下移
                  </Button>
                  <Button
                    size="sm"
                    onClick={() =>
                      setNodes(
                        nodes.filter((_, position) => position !== index),
                      )
                    }
                  >
                    移除二级节
                  </Button>
                </div>
                <ol className="mt-2 space-y-2 border-l border-line pl-3">
                  {node.children.map((child, childIndex) => (
                    <li
                      key={child.id ?? childIndex}
                      className="flex flex-wrap items-end gap-2"
                    >
                      <div className="min-w-48 flex-1">
                        <Field
                          label={`三级标题 ${index + 1}.${childIndex + 1}`}
                        >
                          <Input
                            required
                            maxLength={120}
                            value={child.title}
                            onChange={(event) =>
                              update(index, (item) => ({
                                ...item,
                                children: item.children.map((leaf, position) =>
                                  position === childIndex
                                    ? { ...leaf, title: event.target.value }
                                    : leaf,
                                ),
                              }))
                            }
                          />
                        </Field>
                      </div>
                      <Button
                        size="sm"
                        disabled={!childIndex}
                        onClick={() =>
                          update(index, (item) => ({
                            ...item,
                            children: move(
                              item.children,
                              childIndex,
                              childIndex - 1,
                            ),
                          }))
                        }
                      >
                        上移
                      </Button>
                      <Button
                        size="sm"
                        onClick={() =>
                          update(index, (item) => ({
                            ...item,
                            children: item.children.filter(
                              (_, position) => position !== childIndex,
                            ),
                          }))
                        }
                      >
                        移除三级节
                      </Button>
                    </li>
                  ))}
                </ol>
                <Button
                  size="sm"
                  className="mt-2"
                  disabled={count >= 60}
                  onClick={() =>
                    update(index, (item) => ({
                      ...item,
                      children: [...item.children, { title: "" }],
                    }))
                  }
                >
                  添加三级节
                </Button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-fg-muted">
            当前一级章可直接写作。添加子目录后，正文按末级小节编写。
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={count >= 60}
            onClick={() => setNodes([...nodes, { title: "", children: [] }])}
          >
            添加二级节
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={!changed && !state.needsReview}
          >
            确认子目录
          </Button>
          {changed && <Button onClick={() => onDraft()}>放弃修改</Button>}
        </div>
      </fieldset>
      <p role="status" className="text-xs text-fg-muted">
        {nodes.length
          ? `${leaves} 个写作小节 · ${count} 个目录节点`
          : "使用一级章写作"}
        {state.saved && !changed && !state.needsReview ? " · 子目录已确认" : ""}
      </p>
      {(problem || save.isError) && (
        <p role="alert" className="text-sm text-failed-fg">
          {problem ?? "子目录保存失败，请重试。"}
        </p>
      )}
    </form>
  );
}
