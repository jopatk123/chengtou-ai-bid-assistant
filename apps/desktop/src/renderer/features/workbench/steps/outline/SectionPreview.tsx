import type {
  SuboutlineEditNode,
  SuboutlineEditLeaf,
} from "@chengtou/contracts";
export function SectionPreview({
  nodes,
  number,
  scores,
}: {
  nodes: SuboutlineEditNode[];
  number: string;
  scores: { id: string; name: string }[];
}) {
  const names = new Map(scores.map((s) => [s.id, s.name]));
  function line(n: SuboutlineEditLeaf, prefix: string) {
    const labels = n.scoreIds?.map((id) => names.get(id)).filter(Boolean);
    return (
      <>
        <span className="mr-2 font-mono text-xs text-fg-subtle">{prefix}</span>
        {n.title}
        {labels?.length ? (
          <span className="ml-2 text-xs text-accent-text">
            {labels.join(" · ")}
          </span>
        ) : null}
        {n.focus && <p className="text-xs text-fg-muted">{n.focus}</p>}
      </>
    );
  }
  return (
    <ol className="my-2 space-y-2 border-l border-line pl-3 text-sm">
      {nodes.map((node, i) => {
        const prefix = number + "." + (i + 1);
        return (
          <li key={prefix}>
            {line(node, prefix)}
            {node.children.length > 0 && (
              <ol className="mt-1 space-y-1 pl-4">
                {node.children.map((child, j) => (
                  <li key={j}>{line(child, prefix + "." + (j + 1))}</li>
                ))}
              </ol>
            )}
          </li>
        );
      })}
    </ol>
  );
}
