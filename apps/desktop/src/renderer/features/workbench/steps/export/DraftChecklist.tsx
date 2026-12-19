import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useWorkbenchUi } from "../../../../stores/workbench";
import { SectionBodyEditor } from "../writing/SectionBodyEditor";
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
    <section
      id="export-problems"
      className="rounded-md border border-line bg-surface p-4 text-sm"
    >
      <h3 className="font-medium">智能终审 · 定稿前须先处理这些缺项</h3>
      <div className="divide-y divide-line">
        {groups.map((group) => (
          <div
            key={group.step + ("chapterId" in group ? group.chapterId : "")}
            className="flex items-start justify-between gap-3 py-3"
          >
            <div className="min-w-0 break-words">
              <strong>{group.title}</strong>
              <ul className="ml-4 list-disc text-fg-muted">
                {group.tasks.map((task, i) => (
                  <li
                    key={i}
                    className={
                      task.startsWith("重点核对") || task.includes("★")
                        ? "font-medium text-stale-fg"
                        : undefined
                    }
                  >
                    {/^(?:签章|日期|必填字段|缺少附件)共 \d+ 处待处理：/u.test(
                      task,
                    ) ? (
                      <details>
                        <summary className="cursor-pointer">
                          {task.split("：")[0]}
                        </summary>
                        {task
                          .slice(task.indexOf("：") + 1)
                          .split("；")
                          .map((line, j) => (
                            <p key={j}>{line}</p>
                          ))}
                      </details>
                    ) : (
                      task
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex shrink-0 gap-2">
              {group.step === "writing" && group.editable && (
                <EditChapter
                  projectId={projectId}
                  chapterId={group.chapterId}
                />
              )}
              {group.step === "settings" ? (
                <span>请重命名项目或更换样式</span>
              ) : (
                <Button
                  size="sm"
                  onClick={() => {
                    if (group.step === "settings") return;
                    if (group.step === "writing" || group.step === "business")
                      useWorkbenchUi.setState({
                        writingView:
                          group.step === "business" ? "business" : "technical",
                      });
                    navigate({
                      name: "workbench",
                      projectId,
                      step: group.step === "business" ? "writing" : group.step,
                      ...(group.step === "writing"
                        ? { chapterId: group.chapterId }
                        : {}),
                    });
                  }}
                >
                  {group.step === "writing"
                    ? "打开章节"
                    : group.step === "business"
                      ? "处理商务回填"
                      : group.step === "facts"
                        ? "核实事实"
                        : group.step === "template"
                          ? "查看投标模板"
                          : "查看目录"}
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function EditChapter({
  bodyId,
  suggestion,
  projectId,
  chapterId,
}: {
  projectId: string;
  chapterId: string;
  bodyId?: string;
  suggestion?: string;
}) {
  const client = useQueryClient();
  const edit = useMutation({
    mutationFn: async () => {
      const draft = await window.projects.readSectionDraft(
        projectId,
        chapterId,
      );
      if (
        !draft.adopted ||
        draft.adoptedNeedsReview ||
        (bodyId && bodyId !== draft.adopted.body.id)
      )
        throw Error("正文已变化");
      return draft.adopted.body;
    },
  });
  const refresh = () =>
    Promise.all(
      [
        "workbench",
        "localDraftExport",
        "sectionDraft",
        "section-batch-preview",
        "projects",
      ].map((key) =>
        client.invalidateQueries({
          queryKey: key === "projects" ? [key] : [key, projectId],
        }),
      ),
    );
  return (
    <>
      <Button size="sm" disabled={edit.isPending} onClick={() => edit.mutate()}>
        编辑正文
      </Button>
      {edit.isError && <span role="alert">请打开章节核对</span>}
      {edit.data && (
        <SectionBodyEditor
          projectId={projectId}
          chapterId={chapterId}
          initial={edit.data}
          suggestion={suggestion}
          outdated={false}
          save={(request) =>
            window.projects.saveSectionBodyEdit(projectId, chapterId, request)
          }
          refresh={refresh}
          close={() => edit.reset()}
        />
      )}
    </>
  );
}
