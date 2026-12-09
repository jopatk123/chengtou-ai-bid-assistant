import { Library } from "lucide-react";
import { Badge } from "../../components/Badge";
import { EmptyState } from "../../components/EmptyState";
import { Tab, Tabs, TabsContent, TabsList } from "../../components/Tabs";
import type {
  OutlineNode,
  ScoreItem,
  SourceFile,
} from "../../queries/viewModels";
import { useWorkbenchUi, type ReferenceTab } from "../../stores/workbench";
import { FactReferenceList } from "./FactReferenceList";
import { numberedTitles } from "./outline";
import { SourceRef } from "./SourceRef";
import { SourceViewer } from "./SourceViewer";

type ReferencePanelProps = {
  projectId: string;
  sources: SourceFile[];
  scoreItems: ScoreItem[];
  outline: OutlineNode[];
};

export function ReferencePanel({
  projectId,
  sources,
  scoreItems,
  outline,
}: ReferencePanelProps) {
  const tab = useWorkbenchUi((state) => state.referenceTab);
  const setTab = useWorkbenchUi((state) => state.setReferenceTab);
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => setTab(value as ReferenceTab)}
      className="flex h-full flex-col bg-surface"
    >
      <TabsList className="bg-subtle">
        <Tab value="source">招标原文</Tab>
        <Tab value="scores" count={scoreItems.length}>
          评分项
        </Tab>
        <Tab value="facts">项目事实</Tab>
        <Tab value="knowledge">知识库</Tab>
      </TabsList>
      <TabsContent value="source" className="min-h-0 flex-1">
        <SourceViewer files={sources} />
      </TabsContent>
      <TabsContent value="scores" className="min-h-0 flex-1 overflow-auto">
        <ScoreList items={scoreItems} outline={outline} />
      </TabsContent>
      <TabsContent value="facts" className="min-h-0 flex-1 overflow-auto">
        <FactReferenceList projectId={projectId} outline={outline} />
      </TabsContent>
      <TabsContent value="knowledge" className="flex-1">
        <EmptyState
          icon={Library}
          title="知识库视图尚未开放"
          description="将按当前章节推荐可引用的知识库条目。"
        />
      </TabsContent>
    </Tabs>
  );
}

function ScoreList({
  items,
  outline,
}: {
  items: ScoreItem[];
  outline: OutlineNode[];
}) {
  const titles = numberedTitles(outline);
  const groups = [
    { key: "technical", label: "技术评分项" },
    { key: "business", label: "商务评分项" },
  ] as const;
  return (
    <div className="divide-y divide-line">
      {groups.map((group) => {
        const rows = items.filter((item) => item.category === group.key);
        if (!rows.length) return null;
        const total = rows.reduce((sum, item) => sum + item.points, 0);
        return (
          <section key={group.key}>
            <h3 className="flex items-center justify-between bg-subtle px-3 py-1.5 text-xs font-semibold text-fg-muted">
              {group.label}
              <span className="font-normal tabular-nums">合计 {total} 分</span>
            </h3>
            {rows.map((item) => (
              <div
                key={item.id}
                className="border-t border-line px-3 py-2.5 first:border-t-0"
              >
                <div className="flex items-start gap-2">
                  <span className="min-w-0 flex-1 text-sm font-medium text-fg">
                    {item.name}
                  </span>
                  <span className="text-sm font-semibold text-accent-text tabular-nums">
                    {item.points} 分
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-fg-subtle">
                  {item.criterion}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <SourceRef target={item.source} />
                  {group.key === "technical" &&
                    (item.mappedNodeId ? (
                      <Badge tone="done">
                        → {titles.get(item.mappedNodeId)}
                      </Badge>
                    ) : (
                      <Badge tone="stale">未映射章节</Badge>
                    ))}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
