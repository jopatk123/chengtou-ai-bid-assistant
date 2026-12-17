import type { DraftChecklistGroup } from "@chengtou/contracts";
import { useNavigation } from "../../../../stores/navigation";
import { Button } from "../../../../components/Button";

export function DraftChecklist({
  groups,
  projectId,
}: {
  groups: DraftChecklistGroup[];
  projectId: string;
}) {
  const navigate = useNavigation((s) => s.navigate);
  if (!groups.length) return null;
  return (
    <details className="rounded-md border border-line bg-subtle p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        集中复核清单 · {groups.reduce((n, g) => n + g.tasks.length, 0)} 组
      </summary>
      <p className="my-2 text-fg-muted">
        相同事项按章节和列合并。表格行号从表头下第一行算起，正文块按编辑顺序编号。修改保存后请重新预检。
      </p>
      <div className="max-h-96 divide-y divide-line overflow-auto">
        {groups.map((group) => (
          <div
            className="py-2"
            key={"chapterId" in group ? group.chapterId : group.step}
          >
            <div className="flex items-center justify-between gap-2">
              <strong>{group.title}</strong>
              <Button
                size="sm"
                onClick={() =>
                  navigate(
                    group.step === "writing"
                      ? {
                          name: "workbench",
                          projectId,
                          step: "writing",
                          chapterId: group.chapterId,
                        }
                      : { name: "workbench", projectId, step: group.step },
                  )
                }
              >
                {group.step === "writing"
                  ? "打开章节"
                  : group.step === "facts"
                    ? "核实事实"
                    : group.step === "template"
                      ? "查看投标模板"
                      : "查看目录"}
              </Button>
            </div>
            <ul className="ml-4 list-disc break-words">
              {group.tasks.map((task, i) => (
                <li key={i}>{task}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}
