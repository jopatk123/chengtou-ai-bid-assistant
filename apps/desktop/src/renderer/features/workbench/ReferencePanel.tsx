import { useOutlineSelection } from "../../queries/outlineSelection";
import { Badge } from "../../components/Badge";
import { ScoreList } from "./ScoreList";
import { Tab, Tabs, TabsContent, TabsList } from "../../components/Tabs";
import type {
  OutlineNode,
  ScoreItem,
  SourceFile,
} from "../../queries/viewModels";
import { useWorkbenchUi, type ReferenceTab } from "../../stores/workbench";
import { FactReferenceList } from "./FactReferenceList";
import { KnowledgeReferencePanel } from "./KnowledgeReferencePanel";
import { SourceViewer } from "./SourceViewer";

type ReferencePanelProps = {
  projectId: string;
  sources: SourceFile[];
  scoreItems: ScoreItem[];
  outline: OutlineNode[];
  analysisRevision?: string;
};

export function ReferencePanel({
  projectId,
  sources,
  scoreItems,
  outline,
  analysisRevision,
}: ReferencePanelProps) {
  const tab = useWorkbenchUi((state) => state.referenceTab);
  const selection = useOutlineSelection(
    projectId,
    tab === "scores" && !!analysisRevision,
    analysisRevision,
  );
  const review = selection.data?.review;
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
        <ScoreList
          items={scoreItems}
          outline={outline}
          renderMapping={
            analysisRevision
              ? (item) => {
                  if (selection.isError)
                    return <Badge tone="stale">目录读取失败</Badge>;
                  if (selection.isPending) return null;
                  const entry = review?.coverage.find(
                    (row) => row.scoreId === item.id,
                  );
                  const decision = entry?.decision;
                  if (decision?.kind === "not_applicable")
                    return (
                      <span className="text-xs text-fg-muted">
                        不适用 · {decision.reason}
                      </span>
                    );
                  const chapter =
                    decision?.kind === "chapter" &&
                    review?.chapters.find((c) => c.id === decision.chapterId);
                  return chapter && entry?.status === "mapped" ? (
                    <Badge tone="done">主响应 · {chapter.title}</Badge>
                  ) : (
                    <Badge tone="stale">待关联章节</Badge>
                  );
                }
              : undefined
          }
        />
      </TabsContent>
      <TabsContent value="facts" className="min-h-0 flex-1 overflow-auto">
        <FactReferenceList projectId={projectId} outline={outline} />
      </TabsContent>
      <TabsContent value="knowledge" className="min-h-0 flex-1">
        <KnowledgeReferencePanel projectId={projectId} />
      </TabsContent>
    </Tabs>
  );
}
