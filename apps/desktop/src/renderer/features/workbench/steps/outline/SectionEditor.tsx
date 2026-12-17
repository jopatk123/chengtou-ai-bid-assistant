import type { ScoreItem } from "../../../../queries/viewModels";
import type { SuboutlineEditNode, SectionGuidance } from "@chengtou/contracts";
import { suggestSuboutline } from "./suboutline-suggestion";
import { Button } from "../../../../components/Button";
import { Field, Input } from "../../../../components/Input";
function move<T>(values: T[], from: number, to: number): T[] {
  const result = [...values];
  const [value] = result.splice(from, 1);
  result.splice(to, 0, value);
  return result;
}

export function SectionEditor({
  nodes,
  setNodes,
  scores,
  budget,
  rootId,
}: {
  budget?: number;
  rootId: string;
  nodes: SuboutlineEditNode[];
  setNodes: (nodes: SuboutlineEditNode[]) => void;
  scores: ScoreItem[];
}) {
  const suggestion =
    !nodes.length && budget
      ? suggestSuboutline(
          budget,
          800,
          scores.map((s) => s.name),
        )
      : null;
  const count = nodes.reduce((n, node) => n + 1 + node.children.length, 0);
  function update(
    index: number,
    edit: (node: SuboutlineEditNode) => SuboutlineEditNode,
  ) {
    setNodes(
      nodes.map((node, position) => (position === index ? edit(node) : node)),
    );
  }

  return (
    <div className="mt-2 space-y-2">
      {suggestion && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setNodes(suggestion.nodes)}
        >
          按预算拆为 {suggestion.leaves} 节
        </Button>
      )}
      {nodes.length ? (
        <ol className="space-y-2">
          {nodes.map((node, index) => (
            <li
              id={"section-" + (node.id ?? rootId + "." + index)}
              key={index}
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
                    setNodes(nodes.filter((_, position) => position !== index))
                  }
                >
                  移除二级节
                </Button>
              </div>
              {!node.children.length && (
                <Guidance
                  item={node}
                  scores={scores}
                  onChange={(patch) =>
                    update(index, (item) => ({ ...item, ...patch }))
                  }
                />
              )}
              <ol className="mt-2 space-y-2 border-l border-line pl-3">
                {node.children.map((child, childIndex) => (
                  <li
                    id={
                      "section-" +
                      (child.id ?? rootId + "." + index + "." + childIndex)
                    }
                    key={childIndex}
                    className="flex flex-wrap items-end gap-2"
                  >
                    <div className="min-w-48 flex-1">
                      <Field label={`三级标题 ${index + 1}.${childIndex + 1}`}>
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
                    <Guidance
                      item={child}
                      scores={scores}
                      onChange={(patch) =>
                        update(index, (item) => ({
                          ...item,
                          children: item.children.map((c, j) =>
                            j === childIndex ? { ...c, ...patch } : c,
                          ),
                        }))
                      }
                    />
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
                    children: [
                      ...item.children,
                      { title: uniqueTitle(item.children, "新增子节") },
                    ],
                  }))
                }
              >
                添加三级节
              </Button>
            </li>
          ))}
        </ol>
      ) : null}
      <Button
        size="sm"
        disabled={count >= 60}
        onClick={() =>
          setNodes([
            ...nodes,
            { title: uniqueTitle(nodes, "新增小节"), children: [] },
          ])
        }
      >
        添加二级节
      </Button>
    </div>
  );
}
function uniqueTitle(siblings: { title: string }[], base: string) {
  let i = siblings.length + 1;
  while (siblings.some((n) => n.title === base + i)) i++;
  return base + i;
}
function Guidance({
  item,
  scores,
  onChange,
}: {
  item: SectionGuidance;
  scores: ScoreItem[];
  onChange: (patch: SectionGuidance) => void;
}) {
  return (
    <div className="mt-1 w-full space-y-1 text-xs text-fg-muted">
      <input
        aria-label="小节写作要点"
        className="w-full rounded border border-line bg-subtle px-2 py-1"
        value={item.focus ?? ""}
        maxLength={200}
        placeholder="小节写作要点（可选）"
        onChange={(e) => onChange({ focus: e.target.value })}
      />
      {scores.length > 1 && (
        <div className="flex flex-wrap gap-3">
          {scores.map((s) => (
            <label key={s.id} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={!item.scoreIds?.length || item.scoreIds.includes(s.id)}
                onChange={(e) => {
                  const current = item.scoreIds?.length
                    ? item.scoreIds
                    : scores.map((s) => s.id);
                  onChange({
                    scoreIds: e.target.checked
                      ? [...current, s.id]
                      : current.filter((id) => id !== s.id),
                  });
                }}
              />
              {s.name}
            </label>
          ))}
          <span>未勾选时继承全章评分</span>
        </div>
      )}
    </div>
  );
}
