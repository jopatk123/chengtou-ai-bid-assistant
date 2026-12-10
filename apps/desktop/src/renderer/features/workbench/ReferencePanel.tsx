import { Library } from "lucide-react";
import { ScoreList } from "./ScoreList";
import { EmptyState } from "../../components/EmptyState";
import { Tab, Tabs, TabsContent, TabsList } from "../../components/Tabs";
import type {
  OutlineNode,
  ScoreItem,
  SourceFile,
} from "../../queries/viewModels";
import { useWorkbenchUi, type ReferenceTab } from "../../stores/workbench";
import { FactReferenceList } from "./FactReferenceList";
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
