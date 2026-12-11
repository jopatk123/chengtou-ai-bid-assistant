import type { SectionBodyBlock } from "@chengtou/contracts";

export function SectionBodyPreview({ blocks }: { blocks: SectionBodyBlock[] }) {
  return (
    <div className="selectable space-y-2 break-words text-sm text-fg">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "paragraph":
            return (
              <p key={index} className="whitespace-pre-wrap">
                {block.text}
              </p>
            );
          case "list": {
            const items = block.items.map((item, position) => (
              <li key={position} className="whitespace-pre-wrap">
                {item}
              </li>
            ));
            return block.start === null ? (
              <ul key={index} className="list-disc pl-5">
                {items}
              </ul>
            ) : (
              <ol key={index} start={block.start} className="list-decimal pl-5">
                {items}
              </ol>
            );
          }
          case "table":
            return (
              <div key={index} className="max-w-full overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <caption className="pb-1.5 text-left font-medium">
                    {block.caption}
                  </caption>
                  <thead>
                    <tr>
                      {block.headings.map((heading, column) => (
                        <th
                          key={column}
                          scope="col"
                          className="border border-line bg-subtle px-2 py-1"
                        >
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, column) => (
                          <td
                            key={column}
                            className="border border-line px-2 py-1 align-top whitespace-pre-wrap"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
