import type { SourceBlock } from "@chengtou/contracts";

export function normalizedMarkdown(blocks: SourceBlock[]) {
  return (
    blocks
      .map((block) => {
        if (block.kind === "heading")
          return "#".repeat(Math.min(6, block.level ?? 1)) + " " + block.text;
        if (block.rows?.length) {
          const lines = block.rows.map(
            (row) =>
              "| " +
              row
                .map((cell) =>
                  cell
                    .replaceAll("\\", "\\\\")
                    .replaceAll("|", "\\|")
                    .replaceAll("\n", "<br>"),
                )
                .join(" | ") +
              " |",
          );
          lines.splice(
            1,
            0,
            "| " + block.rows[0].map(() => "---").join(" | ") + " |",
          );
          return lines.join("\n");
        }
        return block.text;
      })
      .join("\n\n") + "\n"
  );
}
