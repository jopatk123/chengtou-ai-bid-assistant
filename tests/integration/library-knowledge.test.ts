import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  deleteKnowledgeDocument,
  getKnowledgeDocument,
  importKnowledgeDocuments,
  listKnowledgeDocuments,
  searchKnowledge,
} from "../../apps/desktop/src/main/modules/library/knowledge";
import { withLibrary } from "../../apps/desktop/src/main/modules/library/library-db";
import {
  addProjectKnowledgeReference,
  listProjectKnowledgeReferences,
  removeProjectKnowledgeReference,
} from "../../apps/desktop/src/main/modules/library/knowledge-references";
import { ProjectStore } from "../../apps/desktop/src/main/projects";

let root: string;
let file: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "chengtou-knowledge-"));
  file = join(root, "library", "library.db");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function writeKnowledge(name: string, content: string): string {
  const path = join(root, name);
  writeFileSync(path, content);
  return path;
}

test("Markdown 导入按标题分块、去重并可检索和删除", async () => {
  const path = writeKnowledge(
    "智慧照明.md",
    [
      "# 智慧照明",
      "",
      "单灯控制器采用 NB-IoT 通信，支持远程调光。",
      "平台对故障进行实时告警。",
      "",
      "# 运维服务",
      "",
      "建立巡检和抢修队伍。",
    ].join("\n"),
  );
  const result = await importKnowledgeDocuments(
    file,
    { category: "技术方案", tags: ["运维"] },
    [path, path],
  );
  expect(result).toMatchObject({
    status: "imported",
    duplicates: 1,
    failures: [],
  });
  if (result.status !== "imported") return;
  expect(result.documents).toHaveLength(1);
  const document = result.documents[0];
  expect(document).toMatchObject({
    name: "智慧照明",
    category: "技术方案",
    tags: ["运维"],
    status: "ready",
    version: 1,
  });
  expect(document.chunkCount).toBe(2);

  const detail = getKnowledgeDocument(file, document.id);
  expect(detail?.chunks[0]).toMatchObject({
    heading: "智慧照明",
    location: "第 3–4 行",
  });
  expect(searchKnowledge(file, { query: "NB-IoT" })).toHaveLength(1);
  expect(searchKnowledge(file, { query: "远程调光" })).toHaveLength(1);
  expect(
    searchKnowledge(file, { query: "远程调光", category: "企业制度" }),
  ).toEqual([]);

  const source = join(
    root,
    "library",
    "knowledge",
    "sources",
    `${document.id}.md`,
  );
  expect(existsSync(source)).toBe(true);
  expect(deleteKnowledgeDocument(file, document.id)).toEqual({
    status: "deleted",
  });
  expect(existsSync(source)).toBe(false);
  expect(listKnowledgeDocuments(file)).toEqual([]);
  expect(searchKnowledge(file, { query: "远程调光" })).toEqual([]);
});

test("DOCX 可独立于项目导入并保留段落位置", async () => {
  const result = await importKnowledgeDocuments(
    file,
    { category: "历史标书" },
    [resolve("resources/fixtures/tender.docx")],
  );
  expect(result).toMatchObject({ status: "imported", failures: [] });
  if (result.status !== "imported" || !result.documents[0]) return;
  const document = result.documents[0];
  expect(document.status).toBe("ready");
  expect(document.chunkCount).toBeGreaterThan(0);
  const detail = getKnowledgeDocument(file, document.id);
  expect(detail?.chunks.length).toBe(document.chunkCount);
  expect(detail?.chunks[0].location).toMatch(/^第 \d+/);
  const phrase = detail!.chunks[0].text.slice(0, 8);
  expect(searchKnowledge(file, { query: phrase }).length).toBeGreaterThan(0);
});

test("不支持的文件和中断记录会给出可见结果", async () => {
  const unsupported = writeKnowledge("说明.pdf", "test");
  const result = await importKnowledgeDocuments(file, { category: "其他" }, [
    unsupported,
  ]);
  expect(result).toMatchObject({
    status: "imported",
    failures: [{ name: "说明.pdf", reason: "unsupported_file" }],
  });

  withLibrary(file, (db) => {
    db.prepare(
      `INSERT INTO knowledge_document
       (id,name,category,tags_json,source_name,source_path,source_sha256,version,chunk_count,status,error,imported_at,updated_at)
       VALUES ('interrupted','中断文档','其他','[]','中断.txt','knowledge/sources/interrupted.txt','hash',1,0,'indexing',NULL,?,?)`,
    ).run(new Date().toISOString(), new Date().toISOString());
  });
  expect(listKnowledgeDocuments(file)[0]).toMatchObject({
    id: "interrupted",
    status: "failed",
    error: "导入中断，请删除后重新导入",
  });
});

test("项目引用只记录版本，上游变化或删除后推导待复核", async () => {
  const path = writeKnowledge("产品资料.txt", "智慧路灯控制器产品说明。");
  const imported = await importKnowledgeDocuments(
    file,
    { category: "产品资料" },
    [path],
  );
  if (imported.status !== "imported" || !imported.documents[0]) return;
  const document = imported.documents[0];
  const store = new ProjectStore(root);
  const { id: projectId } = store.create("知识引用测试");
  const folder = store.projectFolder(projectId);

  expect(addProjectKnowledgeReference(folder, file, document.id)).toMatchObject(
    {
      status: "added",
      reference: { stale: false, missing: false, documentVersion: 1 },
    },
  );
  expect(addProjectKnowledgeReference(folder, file, document.id)).toMatchObject(
    {
      status: "already",
    },
  );

  withLibrary(file, (db) => {
    db.prepare(
      "UPDATE knowledge_document SET version=version+1 WHERE id=?",
    ).run(document.id);
  });
  expect(listProjectKnowledgeReferences(folder, file)[0]).toMatchObject({
    documentVersion: 1,
    currentVersion: 2,
    stale: true,
    missing: false,
  });

  expect(removeProjectKnowledgeReference(folder, document.id)).toEqual({
    status: "removed",
  });
  expect(listProjectKnowledgeReferences(folder, file)).toEqual([]);

  expect(addProjectKnowledgeReference(folder, file, document.id)).toMatchObject(
    {
      status: "added",
      reference: { documentVersion: 2, stale: false },
    },
  );
  expect(deleteKnowledgeDocument(file, document.id)).toEqual({
    status: "deleted",
  });
  expect(listProjectKnowledgeReferences(folder, file)[0]).toMatchObject({
    stale: true,
    missing: true,
    currentVersion: null,
  });
});

test("纯文本从第一行定位，旧库的零基行号只修正一次", async () => {
  const path = writeKnowledge("说明.txt", "第一行\n第二行\n\n# 这也是正文");
  const result = await importKnowledgeDocuments(
    file,
    { category: "技术方案" },
    [path],
  );
  if (result.status !== "imported") throw new Error("导入失败");
  const id = result.documents[0].id;
  const location = () => getKnowledgeDocument(file, id)?.chunks[0].location;
  expect(location()).toBe("第 1–4 行");
  withLibrary(file, (db) => {
    db.exec(
      "UPDATE knowledge_chunk SET location='第 0–3 行'; UPDATE library_meta SET value='5' WHERE key='schema_version'",
    );
  });
  expect(location()).toBe("第 1–4 行");
  expect(location()).toBe("第 1–4 行");
});
