import { Building2, Info, Plus, Upload } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { Tab, Tabs, TabsContent, TabsList } from "../../components/Tabs";
import { isDemoMode } from "../../queries/dataSource";
import { useLibrary } from "../../queries/library";
import { notYet } from "../shared/labels";
import { PageHeader } from "../shared/PageHeader";
import { AssetPanel } from "./AssetPanel";
import { CompanyEditor } from "./CompanyEditor";
import { CompanyPanel } from "./CompanyPanel";
import {
  CertificateTable,
  EmployeeTable,
  PerformanceTable,
} from "./CredentialPanels";
import { KnowledgeTable, StyleTemplateList } from "./ResourcePanels";

export function LibraryPage() {
  const { data: library, isPending } = useLibrary();
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="资料库"
        description="跨项目共用的企业资信、知识库和 Word 样式模板；项目只记录引用，不复制条目本体。"
        actions={
          <>
            <Button icon={Upload} unavailable={notYet("M1-08-03")}>
              导入知识库文档
            </Button>
            <Button
              variant="primary"
              icon={Plus}
              unavailable={notYet("M1-08-02")}
            >
              新增资信条目
            </Button>
          </>
        }
      />
      {isPending || !library ? null : (
        <Tabs defaultValue="company" className="flex min-h-0 flex-1 flex-col">
          <TabsList className="gap-5 bg-surface px-6">
            <Tab value="company">企业信息</Tab>
            <Tab value="certificates" count={library.certificates.length}>
              资质证书
            </Tab>
            <Tab value="employees" count={library.employees.length}>
              员工
            </Tab>
            <Tab value="performances" count={library.performances.length}>
              业绩
            </Tab>
            <Tab value="images" count={library.images.length}>
              证件图片
            </Tab>
            <span aria-hidden className="my-2.5 w-px bg-line" />
            <Tab value="knowledge" count={library.knowledge.length}>
              知识库
            </Tab>
            <Tab value="styles" count={library.styles.length}>
              样式模板
            </Tab>
          </TabsList>
          <Panel value="company">
            {library.company ? (
              <CompanyPanel
                company={library.company}
                onEdit={() => setEditing(true)}
              />
            ) : (
              <EmptyState
                icon={Building2}
                title="还没有企业信息"
                description="填写企业名称与联系方式后，商务回填可直接引用。"
                actions={
                  isDemoMode ? undefined : (
                    <Button variant="primary" onClick={() => setEditing(true)}>
                      填写企业信息
                    </Button>
                  )
                }
              />
            )}
          </Panel>
          <Panel
            value="certificates"
            note="证书 90 天内到期时提醒；过期证书不会被回填选用。"
          >
            <CertificateTable rows={library.certificates} />
          </Panel>
          <Panel
            value="employees"
            note="写作和事实只使用姓名、角色、职称与证书名称，联系方式只用于商务回填。"
          >
            <EmployeeTable rows={library.employees} />
          </Panel>
          <Panel value="performances">
            <PerformanceTable rows={library.performances} />
          </Panel>
          <Panel
            value="images"
            note="按内容哈希去重；被资信条目引用的图片不能直接删除。"
          >
            <AssetPanel rows={library.images} />
          </Panel>
          <Panel
            value="knowledge"
            note="按标题与段落分块，保留来源文件和位置，供写作计划检索引用。"
          >
            <KnowledgeTable rows={library.knowledge} />
          </Panel>
          <Panel
            value="styles"
            note="样式模板只描述 Word 页面与样式，不含项目内容。"
          >
            <StyleTemplateList rows={library.styles} />
          </Panel>
        </Tabs>
      )}
      {!isDemoMode && (
        <CompanyEditor
          open={editing}
          company={library?.company ?? null}
          onOpenChange={setEditing}
        />
      )}
    </div>
  );
}

function Panel({
  value,
  note,
  children,
}: {
  value: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <TabsContent value={value} className="min-h-0 flex-1 overflow-auto p-6">
      {note && (
        <p className="mb-3 flex items-center gap-1.5 text-xs text-fg-subtle">
          <Info className="size-3.5" strokeWidth={1.75} />
          {note}
        </p>
      )}
      {children}
    </TabsContent>
  );
}
