import type { SourceBlock } from "@chengtou/contracts";
import {
  headingCandidates,
  recordScopeCandidates,
} from "./modules/project/bid-scopes";
import { hasColumn, hasTable } from "./infra/db/table-columns";
import type { DatabaseSync } from "node:sqlite";

/** 投标范围可记为「整份文件」，不再强制先选出一个标段。 */
export const SINGLE_SCOPE_SCHEMA_VERSION = 46;

const SOURCE_REMOVAL_SCHEMA_VERSION = 47;

/** 投标模板三张表从该版本起存在，旧项目库没有它们（M2-01）。 */
export const TEMPLATE_SCHEMA_VERSION = 48;

/** 模版字段分类的运行记录从该版本起存在（M2-01-03）。 */
export const TEMPLATE_CLASSIFY_SCHEMA_VERSION = 49;

/** 商务字段回填的运行记录从该版本起存在（M2-02）。 */
export const BUSINESS_FILL_SCHEMA_VERSION = 50;

/** 报价分项与汇总从该版本起存在（M2-03）。 */
export const PRICING_SCHEMA_VERSION = 51;

/** 规则表与放开取值范围的 dependency 表从该版本起存在（M2-02-07 / M2-03-03）。 */
export const RULE_TABLE_SCHEMA_VERSION = 52;

/** 招标报告按范围版本保存，供解析页直接读取。 */
export const TENDER_REPORT_SCHEMA_VERSION = 53;

/** 源文件角色增加补遗、澄清与附件三种取值，SQLite 改不了 CHECK 只能重建列。 */
export const SOURCE_ROLE_EXPAND_SCHEMA_VERSION = 54;

/** 目录改稿前留一份整体备份，供撤销恢复。 */
export const OUTLINE_BACKUP_SCHEMA_VERSION = 55;

/** 模板字段逐项记录被人工改过的键，AI 回填不再覆盖。 */
export const TEMPLATE_FIELD_MANUAL_KEYS_SCHEMA_VERSION = 56;

/** 服务期限确认不再绑定目录确认，outline_confirmation_id 可为空。 */
export const SERVICE_PERIOD_DECOUPLE_SCHEMA_VERSION = 57;

export const PROJECT_SCHEMA_VERSION = SERVICE_PERIOD_DECOUPLE_SCHEMA_VERSION;

/** 批量写作表从该版本起存在，旧项目库没有这两张表。 */
export const SECTION_BATCH_SCHEMA_VERSION = 26;

/** 任务列表清理标记从该版本起存在，旧项目库没有这一列。 */
export const TASK_DISMISS_SCHEMA_VERSION = 27;

/** 源文件角色从该版本起存在，旧项目库没有这一列。 */
export const SOURCE_ROLE_SCHEMA_VERSION = 28;

/** 补遗决议从该版本起存在，旧项目库没有这张表。 */
export const ADDENDUM_DECISION_SCHEMA_VERSION = 29;

/** 目录审核意见处理记录从该版本起存在，旧项目库没有这张表。 */
export const OUTLINE_REVIEW_SCHEMA_VERSION = 30;

/** 事实表从该版本起存在，旧项目库没有这三张表。 */
export const FACT_SHEET_SCHEMA_VERSION = 31;

/** 目录审核 AI 检查的运行记录从该版本起存在，旧项目库没有这张表。 */
export const OUTLINE_REVIEW_AI_SCHEMA_VERSION = 32;

/** 事实起草的运行记录从该版本起存在，旧项目库没有这张表。 */
export const FACT_DRAFT_SCHEMA_VERSION = 33;

/** 依赖记录从该版本起存在，旧项目库没有这张表。 */
export const DEPENDENCY_SCHEMA_VERSION = 34;

/** AI 补全值的核实记录从该版本起存在，旧项目库没有这两列。 */
export const FACT_VERIFICATION_SCHEMA_VERSION = 35;

/** 模型一致性核对的运行记录从该版本起存在，旧项目库没有这张表。 */
export const CONSISTENCY_MODEL_SCHEMA_VERSION = 36;

/** 字数调整的运行记录从该版本起存在，旧项目库没有这张表。 */
export const SECTION_LENGTH_SCHEMA_VERSION = 37;

/** 补遗冲突模型识别的运行记录从该版本起存在，旧项目库没有这张表。 */
export const SOURCE_CONFLICT_MODEL_SCHEMA_VERSION = 38;

/** 人员要求与人员选择从该版本起存在，旧项目库没有这张表。 */
export const PERSON_SELECTION_SCHEMA_VERSION = 39;

/** 项目内图片资源从该版本起存在，旧项目库没有这张表。 */
export const ASSET_SCHEMA_VERSION = 40;

/** AI 图片生成的运行记录从该版本起存在，旧项目库没有这张表。 */
export const ASSET_IMAGE_RUN_SCHEMA_VERSION = 41;

/** 导出件的字数与待填写数量从该版本起存在，旧项目库没有这两列。 */
export const DRAFT_EXPORT_STATS_SCHEMA_VERSION = 42;

/** 项目对资料库知识条目的引用从该版本起存在，不复制条目正文。 */
export const KNOWLEDGE_REFERENCE_SCHEMA_VERSION = 43;

/** 依赖上游新增知识文档；该版本起待复核可按资料库版号推导。 */
export const SECTION_KNOWLEDGE_SCHEMA_VERSION = 44;

/** 导出记录从该版本起区分草稿与定稿，同一快照可各留一条。 */
export const DRAFT_EXPORT_MODE_SCHEMA_VERSION = 45;

/**
 * 项目库迁移：按版本顺序逐条执行，`to` 是该条执行后的 user_version。
 * 新增迁移只需在末尾追加一项并同步 PROJECT_SCHEMA_VERSION，不要修改已有条目。
 * v1（project / step_state 两张基础表）由 ProjectStore 建库时直接写入，不在此列。
 */
export const migrations: ReadonlyArray<{
  readonly to: number;
  readonly name: string;
  readonly up: (db: DatabaseSync) => void;
}> = [
  {
    to: 2,
    name: "建表 sample_task",
    up: (db) => {
      db.exec(`CREATE TABLE sample_task (
          id INTEGER PRIMARY KEY,
          input TEXT NOT NULL,
          input_hash TEXT UNIQUE NOT NULL,
          artifact_path TEXT UNIQUE,
          CHECK (artifact_path IS NULL OR length(artifact_path) > 0)
        );
        PRAGMA user_version=2;`);
    },
  },
  {
    to: 3,
    name: "建表 source_file",
    up: (db) => {
      db.exec(`CREATE TABLE source_file (
          id TEXT PRIMARY KEY, original_name TEXT NOT NULL, stored_path TEXT NOT NULL UNIQUE,
          size_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL UNIQUE, imported_at TEXT NOT NULL
        ); PRAGMA user_version=3;`);
    },
  },
  {
    to: 4,
    name: "建表 source_block，source_file 加列 generation，source_file 加列 conversion_error",
    up: (db) => {
      db.exec(`ALTER TABLE source_file ADD COLUMN generation INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE source_file ADD COLUMN conversion_error TEXT;
        CREATE TABLE source_block (
          source_file_id TEXT NOT NULL REFERENCES source_file(id), generation INTEGER NOT NULL,
          ordinal INTEGER NOT NULL, content_json TEXT NOT NULL,
          PRIMARY KEY(source_file_id,generation,ordinal)
        ); PRAGMA user_version=4;`);
    },
  },
  {
    to: 5,
    name: "建表 bid_scope，建表 scope_choice",
    up: (db) => {
      db.exec(`CREATE TABLE bid_scope (
          id INTEGER PRIMARY KEY,source_file_id TEXT NOT NULL,generation INTEGER NOT NULL,ordinal INTEGER NOT NULL,name TEXT NOT NULL,
          UNIQUE(source_file_id,generation,ordinal,name),
          FOREIGN KEY(source_file_id,generation,ordinal) REFERENCES source_block(source_file_id,generation,ordinal)
        );
        CREATE TABLE scope_choice (revision TEXT PRIMARY KEY,scope_id INTEGER NOT NULL REFERENCES bid_scope(id));
        PRAGMA user_version=5;`);
      for (const row of db
        .prepare("SELECT id,generation FROM source_file WHERE generation>0")
        .all()) {
        const blocks = db
          .prepare(
            "SELECT content_json FROM source_block WHERE source_file_id=? AND generation=? ORDER BY ordinal",
          )
          .all(row.id, row.generation)
          .map(
            (block) => JSON.parse(String(block.content_json)) as SourceBlock,
          );
        recordScopeCandidates(
          db,
          String(row.id),
          Number(row.generation),
          headingCandidates(blocks),
        );
      }
    },
  },
  {
    to: 6,
    name: "建表 scope_version",
    up: (db) => {
      db.exec(`CREATE TABLE scope_version(version INTEGER PRIMARY KEY, token TEXT NOT NULL, payload_json TEXT NOT NULL, confirmed_at TEXT NOT NULL);
        PRAGMA user_version=6;`);
    },
  },
  {
    to: 7,
    name: "建表 project_info_result，建触发器 invalidate_project_info",
    up: (db) => {
      db.exec(`CREATE TABLE project_info_result (
        version INTEGER PRIMARY KEY,scope_version INTEGER NOT NULL REFERENCES scope_version(version),
        fields_json TEXT NOT NULL,error TEXT,created_at TEXT NOT NULL);
        CREATE TRIGGER invalidate_project_info AFTER UPDATE OF status ON step_state
        WHEN NEW.step_key='import' AND OLD.status='completed' AND NEW.status!='completed'
        BEGIN UPDATE step_state SET status='stale' WHERE step_key='analysis' AND status!='not_started'; END;
        PRAGMA user_version=7;`);
    },
  },
  {
    to: 8,
    name: "建表 analysis_result，删表 project_info_result",
    up: (db) => {
      db.exec(`CREATE TABLE analysis_result (
        item_key TEXT NOT NULL, version INTEGER NOT NULL,scope_version INTEGER NOT NULL REFERENCES scope_version(version),
        payload_json TEXT NOT NULL,error TEXT,created_at TEXT NOT NULL,PRIMARY KEY(item_key,version));
        INSERT INTO analysis_result SELECT 'projectInfo',version,scope_version,CASE WHEN error IS NULL THEN fields_json ELSE 'null' END,error,created_at FROM project_info_result;
        DROP TABLE project_info_result;
        PRAGMA user_version=8;`);
    },
  },
  {
    to: 9,
    name: "建表 analysis_confirmation",
    up: (db) => {
      db.exec(`CREATE TABLE analysis_confirmation (
          scope_version INTEGER NOT NULL REFERENCES scope_version(version),
          result_versions TEXT NOT NULL, confirmed_at TEXT NOT NULL,
          PRIMARY KEY(scope_version, result_versions)
        ); PRAGMA user_version=9;`);
    },
  },
  {
    to: 10,
    name: "建表 outline_draft",
    up: (db) => {
      db.exec(`CREATE TABLE outline_draft (
          id INTEGER PRIMARY KEY CHECK (id=1),
          scope_version INTEGER NOT NULL REFERENCES scope_version(version),
          analysis_confirmed_at TEXT NOT NULL,
          chapters_json TEXT NOT NULL,
          saved_at TEXT NOT NULL
        ); PRAGMA user_version=10;`);
    },
  },
  {
    to: 11,
    name: "outline_draft 加列 analysis_revision",
    up: (db) => {
      db.exec(`ALTER TABLE outline_draft ADD COLUMN analysis_revision TEXT;
        UPDATE outline_draft SET analysis_revision=(
          SELECT CASE WHEN count(*)=1 THEN min(result_versions) END
          FROM analysis_confirmation
          WHERE scope_version=outline_draft.scope_version
            AND confirmed_at=outline_draft.analysis_confirmed_at
        );
        PRAGMA user_version=11;`);
    },
  },
  {
    to: 13,
    name: "建表 outline_score_mapping，建表 outline_confirmation",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS outline_score_mapping (
          scope_version INTEGER NOT NULL,
          analysis_revision TEXT NOT NULL,
          score_id TEXT NOT NULL,
          chapter_id TEXT,
          not_applicable_reason TEXT,
          PRIMARY KEY (scope_version,analysis_revision,score_id),
          FOREIGN KEY (scope_version,analysis_revision)
            REFERENCES analysis_confirmation(scope_version,result_versions),
          CHECK ((chapter_id IS NULL) != (not_applicable_reason IS NULL))
        ); PRAGMA user_version=12;`);
      db.exec(`CREATE TABLE outline_confirmation (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          scope_version INTEGER NOT NULL,
          analysis_revision TEXT NOT NULL,
          review_key TEXT NOT NULL,
          snapshot_json TEXT NOT NULL,
          confirmed_at TEXT NOT NULL,
          FOREIGN KEY (scope_version,analysis_revision)
            REFERENCES analysis_confirmation(scope_version,result_versions)
        ); PRAGMA user_version=13;`);
    },
  },
  {
    to: 14,
    name: "建表 project_fact_confirmation，建索引 project_fact_confirmation_latest",
    up: (db) => {
      db.exec(`CREATE TABLE project_fact_confirmation (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          fact_key TEXT NOT NULL,
          outline_confirmation_id TEXT NOT NULL REFERENCES outline_confirmation(id),
          review_key TEXT NOT NULL,
          snapshot_json TEXT NOT NULL,
          confirmed_at TEXT NOT NULL
        );
        CREATE INDEX project_fact_confirmation_latest
          ON project_fact_confirmation (fact_key, sequence DESC);
        PRAGMA user_version=14;`);
    },
  },
  {
    to: 15,
    name: "建表 section_candidate，建表 section_adoption，建索引 section_candidate_latest",
    up: (db) => {
      db.exec(`CREATE TABLE section_candidate (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          chapter_id TEXT NOT NULL,
          outline_confirmation_id TEXT NOT NULL REFERENCES outline_confirmation(id),
          fact_confirmation_id TEXT NOT NULL REFERENCES project_fact_confirmation(id),
          basis_key TEXT NOT NULL,
          content_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE (chapter_id, basis_key)
        );
        CREATE INDEX section_candidate_latest ON section_candidate (chapter_id, sequence DESC);
        CREATE TABLE section_adoption (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          candidate_id TEXT NOT NULL UNIQUE REFERENCES section_candidate(id),
          adopted_at TEXT NOT NULL
        );
        PRAGMA user_version=15;`);
    },
  },
  {
    to: 16,
    name: "建表 draft_export_snapshot",
    up: (db) => {
      db.exec(`CREATE TABLE draft_export_snapshot (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          review_key TEXT NOT NULL UNIQUE,
          snapshot_json TEXT NOT NULL,
          frozen_at TEXT NOT NULL
        );
        PRAGMA user_version=16;`);
    },
  },
  {
    to: 17,
    name: "建表 draft_export_file",
    up: (db) => {
      db.exec(`CREATE TABLE draft_export_file (
          sequence INTEGER PRIMARY KEY,
          snapshot_id TEXT NOT NULL UNIQUE REFERENCES draft_export_snapshot(id),
          sha256 TEXT NOT NULL,
          published_at TEXT NOT NULL,
          pending_count INTEGER NOT NULL
        );
        PRAGMA user_version=17;`);
    },
  },
  {
    to: 18,
    name: "建表 section_body_edit，建索引 section_body_edit_latest",
    up: (db) => {
      db.exec(`CREATE TABLE section_body_edit (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          adoption_id TEXT NOT NULL REFERENCES section_adoption(id),
          parent_body_id TEXT NOT NULL,
          paragraphs_json TEXT NOT NULL,
          saved_at TEXT NOT NULL
        );
        CREATE INDEX section_body_edit_latest ON section_body_edit (adoption_id, sequence DESC);
        PRAGMA user_version=18;`);
    },
  },
  {
    to: 19,
    name: "outline_draft 加列 version",
    up: (db) => {
      // main v12 already has the draft revision column. dot v12–18 do not.
      if (
        !db
          .prepare(
            "SELECT 1 FROM pragma_table_info('outline_draft') WHERE name='version'",
          )
          .get()
      )
        db.exec(
          "ALTER TABLE outline_draft ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)",
        );
      db.exec("PRAGMA user_version=19");
    },
  },
  {
    to: 20,
    name: "建表 section_writing_plan，建索引 section_writing_plan_latest",
    up: (db) => {
      db.exec(`CREATE TABLE section_writing_plan (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          chapter_id TEXT NOT NULL,
          outline_confirmation_id TEXT NOT NULL REFERENCES outline_confirmation(id),
          fact_confirmation_id TEXT NOT NULL REFERENCES project_fact_confirmation(id),
          parent_plan_id TEXT REFERENCES section_writing_plan(id),
          basis_key TEXT NOT NULL,
          plan_json TEXT NOT NULL,
          saved_at TEXT NOT NULL
        );
        CREATE INDEX section_writing_plan_latest
          ON section_writing_plan(chapter_id,sequence DESC);
        PRAGMA user_version=20;`);
    },
  },
  {
    to: 21,
    name: "建表 section_offline_candidate，建索引 section_offline_candidate_latest",
    up: (db) => {
      db.exec(`CREATE TABLE section_offline_candidate (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          chapter_id TEXT NOT NULL,
          parent_id TEXT REFERENCES section_offline_candidate(id),
          plan_id TEXT NOT NULL REFERENCES section_writing_plan(id),
          outline_confirmation_id TEXT NOT NULL REFERENCES outline_confirmation(id),
          fact_confirmation_id TEXT NOT NULL REFERENCES project_fact_confirmation(id),
          input_key TEXT NOT NULL,
          body_json TEXT NOT NULL,
          saved_at TEXT NOT NULL
        );
        CREATE INDEX section_offline_candidate_latest
          ON section_offline_candidate(chapter_id,sequence DESC);
        PRAGMA user_version=21;`);
    },
  },
  {
    to: 22,
    name: "建表 section_model_run，建索引 section_model_run_latest，建索引 section_model_run_active",
    up: (db) => {
      db.exec(`CREATE TABLE section_model_run (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          chapter_id TEXT NOT NULL,
          plan_id TEXT NOT NULL REFERENCES section_writing_plan(id),
          input_key TEXT NOT NULL,
          request_key TEXT NOT NULL,
          worker_id TEXT NOT NULL,
          worker_pid INTEGER NOT NULL CHECK (worker_pid > 0),
          expires_at INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running','completed','failed','cancelled','interrupted','input_changed')),
          model TEXT NOT NULL,
          request_json TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          elapsed_ms INTEGER,
          input_tokens INTEGER,
          output_tokens INTEGER,
          failure_json TEXT,
          response_text TEXT,
          body_json TEXT,
          CHECK ((status='completed') = (body_json IS NOT NULL)),
          CHECK ((status='running') = (finished_at IS NULL))
        );
        CREATE INDEX section_model_run_latest ON section_model_run(chapter_id,sequence DESC);
        CREATE UNIQUE INDEX section_model_run_active ON section_model_run(chapter_id) WHERE status='running';
        PRAGMA user_version=22;`);
    },
  },
  {
    to: 23,
    name: "建表 section_adoption_next，建表 section_body_edit_next，建索引 section_adoption_candidate，建索引 section_body_edit_latest，section_adoption_next 改名 section_adoption，section_body_edit_next 改名 section_body_edit，删表 section_body_edit，删表 section_adoption",
    up: (db) => {
      db.exec(`CREATE TABLE section_adoption_next (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          candidate_id TEXT NOT NULL REFERENCES section_candidate(id),
          adopted_at TEXT NOT NULL
        );
        INSERT INTO section_adoption_next SELECT * FROM section_adoption;
        CREATE TABLE section_body_edit_next (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          adoption_id TEXT NOT NULL REFERENCES section_adoption_next(id),
          parent_body_id TEXT NOT NULL,
          paragraphs_json TEXT NOT NULL,
          saved_at TEXT NOT NULL
        );
        INSERT INTO section_body_edit_next
          SELECT sequence,id,adoption_id,parent_body_id,paragraphs_json,saved_at FROM section_body_edit;
        DROP TABLE section_body_edit;
        DROP TABLE section_adoption;
        ALTER TABLE section_adoption_next RENAME TO section_adoption;
        ALTER TABLE section_body_edit_next RENAME TO section_body_edit;
        CREATE INDEX section_adoption_candidate ON section_adoption(candidate_id,sequence DESC);
        CREATE INDEX section_body_edit_latest ON section_body_edit(adoption_id,sequence DESC);
        PRAGMA user_version=23;`);
    },
  },
  {
    to: 24,
    name: "section_body_edit 加列 markdown，section_body_edit 加列 content_html",
    up: (db) => {
      db.exec(`ALTER TABLE section_body_edit ADD COLUMN markdown TEXT;
        ALTER TABLE section_body_edit ADD COLUMN content_html TEXT;
        PRAGMA user_version=24;`);
    },
  },
  {
    to: 25,
    name: "建表 suboutline_confirmation，建索引 suboutline_confirmation_latest",
    up: (db) => {
      db.exec(`CREATE TABLE suboutline_confirmation (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          root_id TEXT NOT NULL,
          outline_confirmation_id TEXT NOT NULL REFERENCES outline_confirmation(id),
          parent_id TEXT REFERENCES suboutline_confirmation(id),
          nodes_json TEXT NOT NULL,
          saved_at TEXT NOT NULL
        );
        CREATE INDEX suboutline_confirmation_latest ON suboutline_confirmation(root_id,sequence DESC);
        PRAGMA user_version=25;`);
    },
  },
  {
    to: SECTION_BATCH_SCHEMA_VERSION,
    name: "建表 section_batch，建表 section_batch_item",
    up: (db) => {
      db.exec(`CREATE TABLE section_batch (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          settings_revision TEXT NOT NULL,
          concurrency INTEGER NOT NULL CHECK (concurrency BETWEEN 1 AND 4),
          status TEXT NOT NULL CHECK (status IN ('running','paused','completed','cancelled','interrupted')),
          model TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE section_batch_item (
          batch_id TEXT NOT NULL REFERENCES section_batch(id),
          position INTEGER NOT NULL,
          chapter_id TEXT NOT NULL,
          chapter_number TEXT NOT NULL,
          chapter_title TEXT NOT NULL,
          review_key TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('queued','running','completed','failed','cancelled','blocked','interrupted')),
          run_id TEXT,
          attempts INTEGER NOT NULL DEFAULT 0,
          reason TEXT,
          failure_json TEXT,
          started_at TEXT,
          finished_at TEXT,
          elapsed_ms INTEGER,
          input_tokens INTEGER,
          output_tokens INTEGER,
          model TEXT,
          PRIMARY KEY (batch_id, position),
          UNIQUE (batch_id, chapter_id)
        );
        PRAGMA user_version=${SECTION_BATCH_SCHEMA_VERSION};`);
    },
  },
  {
    to: TASK_DISMISS_SCHEMA_VERSION,
    name: "section_model_run 加列 dismissed_at，section_batch 加列 dismissed_at",
    up: (db) => {
      db.exec(`ALTER TABLE section_model_run ADD COLUMN dismissed_at TEXT;
        ALTER TABLE section_batch ADD COLUMN dismissed_at TEXT;
        PRAGMA user_version=${TASK_DISMISS_SCHEMA_VERSION};`);
    },
  },
  {
    to: SOURCE_ROLE_SCHEMA_VERSION,
    name: "source_file 加列 role",
    up: (db) => {
      // 模拟旧库的测试会保留已加过角色列的源文件表，列已在时只推进版本。
      if (!hasColumn(db, "source_file", "role")) {
        db.exec(`ALTER TABLE source_file ADD COLUMN role TEXT NOT NULL DEFAULT 'tender'
        CHECK (role IN ('tender','addendum','clarification'));`);
      }
      db.exec(`PRAGMA user_version=${SOURCE_ROLE_SCHEMA_VERSION};`);
    },
  },
  {
    to: ADDENDUM_DECISION_SCHEMA_VERSION,
    name: "建表 addendum_decision",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS addendum_decision (
          conflict_key TEXT PRIMARY KEY,
          decision TEXT NOT NULL CHECK (decision IN ('adopt_revised','keep_original')),
          decided_at TEXT NOT NULL
        );
        PRAGMA user_version=${ADDENDUM_DECISION_SCHEMA_VERSION};`);
    },
  },
  {
    to: OUTLINE_REVIEW_SCHEMA_VERSION,
    name: "建表 outline_review_disposition",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS outline_review_disposition (
          issue_id TEXT PRIMARY KEY,
          disposition TEXT NOT NULL CHECK (disposition IN ('adopted','ignored')),
          reason TEXT,
          handled_at TEXT NOT NULL
        );
        PRAGMA user_version=${OUTLINE_REVIEW_SCHEMA_VERSION};`);
    },
  },
  {
    to: FACT_SHEET_SCHEMA_VERSION,
    name: "建表 fact_sheet，建表 fact_group，建表 fact_item，建索引 fact_item_group",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS fact_sheet (
          id INTEGER PRIMARY KEY CHECK (id=1),
          default_strategy TEXT NOT NULL CHECK (default_strategy IN ('fabricate','omit','placeholder')),
          version INTEGER NOT NULL CHECK (version > 0),
          confirmed_version INTEGER,
          confirmed_at TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS fact_group (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          sort_order INTEGER NOT NULL,
          version INTEGER NOT NULL CHECK (version > 0),
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS fact_item (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL REFERENCES fact_group(id),
          label TEXT NOT NULL,
          value_text TEXT,
          value_strategy TEXT NOT NULL CHECK (value_strategy IN ('inherit','fabricate','omit','placeholder')),
          source_kind TEXT NOT NULL CHECK (source_kind IN ('credential','tender','knowledge','user','ai')),
          source_ref_json TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('draft','confirmed','stale')),
          sort_order INTEGER NOT NULL,
          version INTEGER NOT NULL CHECK (version > 0),
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS fact_item_group ON fact_item (group_id, sort_order);
        PRAGMA user_version=${FACT_SHEET_SCHEMA_VERSION};`);
    },
  },
  {
    to: OUTLINE_REVIEW_AI_SCHEMA_VERSION,
    name: "建表 outline_review_ai_run，建索引 outline_review_ai_run_latest，建索引 outline_review_ai_run_active",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS outline_review_ai_run (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          basis_key TEXT NOT NULL,
          worker_id TEXT NOT NULL,
          worker_pid INTEGER NOT NULL CHECK (worker_pid > 0),
          expires_at INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running','completed','failed','cancelled','interrupted','input_changed')),
          model TEXT NOT NULL,
          request_json TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          elapsed_ms INTEGER,
          input_tokens INTEGER,
          output_tokens INTEGER,
          failure_json TEXT,
          response_text TEXT,
          issues_json TEXT,
          dismissed_at TEXT,
          CHECK ((status='completed') = (issues_json IS NOT NULL)),
          CHECK ((status='running') = (finished_at IS NULL))
        );
        CREATE INDEX IF NOT EXISTS outline_review_ai_run_latest
          ON outline_review_ai_run (sequence DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS outline_review_ai_run_active
          ON outline_review_ai_run (status) WHERE status='running';
        PRAGMA user_version=${OUTLINE_REVIEW_AI_SCHEMA_VERSION};`);
    },
  },
  {
    to: FACT_DRAFT_SCHEMA_VERSION,
    name: "建表 fact_draft_run，建索引 fact_draft_run_latest，建索引 fact_draft_run_active",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS fact_draft_run (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          basis_key TEXT NOT NULL,
          worker_id TEXT NOT NULL,
          worker_pid INTEGER NOT NULL CHECK (worker_pid > 0),
          expires_at INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running','completed','failed','cancelled','interrupted','input_changed')),
          model TEXT NOT NULL,
          request_json TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          elapsed_ms INTEGER,
          input_tokens INTEGER,
          output_tokens INTEGER,
          failure_json TEXT,
          response_text TEXT,
          candidates_json TEXT,
          dismissed_at TEXT,
          CHECK ((status='completed') = (candidates_json IS NOT NULL)),
          CHECK ((status='running') = (finished_at IS NULL))
        );
        CREATE INDEX IF NOT EXISTS fact_draft_run_latest
          ON fact_draft_run (sequence DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS fact_draft_run_active
          ON fact_draft_run (status) WHERE status='running';
        PRAGMA user_version=${FACT_DRAFT_SCHEMA_VERSION};`);
    },
  },
  {
    to: DEPENDENCY_SCHEMA_VERSION,
    name: "建表 dependency，建索引 dependency_dep",
    up: (db) => {
      // owner 是待复核的下游，dep 是它引用的上游；取值范围随功能落地逐步放开。
      db.exec(`CREATE TABLE IF NOT EXISTS dependency (
          owner_type TEXT NOT NULL CHECK (owner_type IN ('fact_item','section_adoption')),
          owner_id TEXT NOT NULL,
          dep_type TEXT NOT NULL CHECK (dep_type IN ('analysis','fact')),
          dep_id TEXT NOT NULL,
          dep_version INTEGER NOT NULL CHECK (dep_version > 0),
          PRIMARY KEY (owner_type, owner_id, dep_type, dep_id)
        );
        CREATE INDEX IF NOT EXISTS dependency_dep ON dependency (dep_type, dep_id);
        PRAGMA user_version=${DEPENDENCY_SCHEMA_VERSION};`);
    },
  },
  {
    to: FACT_VERIFICATION_SCHEMA_VERSION,
    name: "fact_item 加列 verified_version，fact_item 加列 verified_at",
    up: (db) => {
      // 核实记录对应的条目版本；内容再变时版本不等，读取时即重新待核实。
      if (!hasColumn(db, "fact_item", "verified_version"))
        db.exec("ALTER TABLE fact_item ADD COLUMN verified_version INTEGER");
      if (!hasColumn(db, "fact_item", "verified_at"))
        db.exec("ALTER TABLE fact_item ADD COLUMN verified_at TEXT");
      db.exec(`PRAGMA user_version=${FACT_VERIFICATION_SCHEMA_VERSION};`);
    },
  },
  {
    to: CONSISTENCY_MODEL_SCHEMA_VERSION,
    name: "建表 consistency_model_run，建索引 consistency_model_run_latest，建索引 consistency_model_run_active",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS consistency_model_run (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          basis_key TEXT NOT NULL,
          worker_id TEXT NOT NULL,
          worker_pid INTEGER NOT NULL CHECK (worker_pid > 0),
          expires_at INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running','completed','failed','cancelled','interrupted','input_changed')),
          model TEXT NOT NULL,
          request_json TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          elapsed_ms INTEGER,
          input_tokens INTEGER,
          output_tokens INTEGER,
          failure_json TEXT,
          response_text TEXT,
          issues_json TEXT,
          dismissed_at TEXT,
          CHECK ((status='completed') = (issues_json IS NOT NULL)),
          CHECK ((status='running') = (finished_at IS NULL))
        );
        CREATE INDEX IF NOT EXISTS consistency_model_run_latest
          ON consistency_model_run (sequence DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS consistency_model_run_active
          ON consistency_model_run (status) WHERE status='running';
        PRAGMA user_version=${CONSISTENCY_MODEL_SCHEMA_VERSION};`);
    },
  },
  {
    to: SECTION_LENGTH_SCHEMA_VERSION,
    name: "建表 section_length_run，建索引 section_length_run_latest，建索引 section_length_run_active",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS section_length_run (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          chapter_id TEXT NOT NULL,
          plan_id TEXT NOT NULL REFERENCES section_writing_plan(id),
          input_key TEXT NOT NULL,
          request_key TEXT NOT NULL,
          worker_id TEXT NOT NULL,
          worker_pid INTEGER NOT NULL CHECK (worker_pid > 0),
          expires_at INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running','completed','failed','cancelled','interrupted','input_changed')),
          model TEXT NOT NULL,
          direction TEXT NOT NULL CHECK (direction IN ('expand','compress')),
          target_words INTEGER NOT NULL CHECK (target_words > 0),
          current_words INTEGER NOT NULL CHECK (current_words >= 0),
          request_json TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          elapsed_ms INTEGER,
          input_tokens INTEGER,
          output_tokens INTEGER,
          failure_json TEXT,
          response_text TEXT,
          body_json TEXT,
          dismissed_at TEXT,
          CHECK ((status='completed') = (body_json IS NOT NULL)),
          CHECK ((status='running') = (finished_at IS NULL))
        );
        CREATE INDEX IF NOT EXISTS section_length_run_latest
          ON section_length_run (chapter_id, sequence DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS section_length_run_active
          ON section_length_run (chapter_id) WHERE status='running';
        PRAGMA user_version=${SECTION_LENGTH_SCHEMA_VERSION};`);
    },
  },
  {
    to: SOURCE_CONFLICT_MODEL_SCHEMA_VERSION,
    name: "建表 source_conflict_run，建索引 source_conflict_run_latest，建索引 source_conflict_run_active",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS source_conflict_run (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          basis_key TEXT NOT NULL,
          worker_id TEXT NOT NULL,
          worker_pid INTEGER NOT NULL CHECK (worker_pid > 0),
          expires_at INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running','completed','failed','cancelled','interrupted','input_changed')),
          model TEXT NOT NULL,
          request_json TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          elapsed_ms INTEGER,
          input_tokens INTEGER,
          output_tokens INTEGER,
          failure_json TEXT,
          response_text TEXT,
          findings_json TEXT,
          dismissed_at TEXT,
          CHECK ((status='completed') = (findings_json IS NOT NULL)),
          CHECK ((status='running') = (finished_at IS NULL))
        );
        CREATE INDEX IF NOT EXISTS source_conflict_run_latest
          ON source_conflict_run (sequence DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS source_conflict_run_active
          ON source_conflict_run (status) WHERE status='running';
        PRAGMA user_version=${SOURCE_CONFLICT_MODEL_SCHEMA_VERSION};`);
    },
  },
  {
    to: PERSON_SELECTION_SCHEMA_VERSION,
    name: "建表 person_requirement",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS person_requirement (
          id TEXT PRIMARY KEY,
          role TEXT NOT NULL,
          certificates_json TEXT NOT NULL,
          title_keyword TEXT,
          min_years INTEGER,
          note TEXT,
          employee_id TEXT,
          employee_name TEXT,
          employee_updated_at TEXT,
          fact_item_ids_json TEXT NOT NULL,
          sort_order INTEGER NOT NULL,
          updated_at TEXT NOT NULL
        );
        PRAGMA user_version=${PERSON_SELECTION_SCHEMA_VERSION};`);
    },
  },
  {
    to: ASSET_SCHEMA_VERSION,
    name: "建表 asset，建索引 asset_node",
    up: (db) => {
      // 有文件即就绪；失败必带原因，待生成与失败都没有文件。
      db.exec(`CREATE TABLE IF NOT EXISTS asset (
          id TEXT PRIMARY KEY,
          node_id TEXT,
          kind TEXT NOT NULL CHECK (kind IN ('ai_image','mermaid','html_image','original','library','attachment')),
          status TEXT NOT NULL CHECK (status IN ('pending','ready','failed')),
          file_path TEXT,
          format TEXT CHECK (format IS NULL OR format IN ('png','jpeg','gif','bmp','webp')),
          width INTEGER CHECK (width IS NULL OR width > 0),
          height INTEGER CHECK (height IS NULL OR height > 0),
          size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
          sha256 TEXT,
          prompt TEXT,
          generation_mode TEXT,
          source_ref TEXT,
          failure TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          CHECK ((status='ready') = (file_path IS NOT NULL)),
          CHECK ((status='failed') = (failure IS NOT NULL)),
          CHECK ((status='ready') = (sha256 IS NOT NULL))
        );
        CREATE INDEX IF NOT EXISTS asset_node ON asset (node_id, created_at);
        PRAGMA user_version=${ASSET_SCHEMA_VERSION};`);
    },
  },
  {
    to: ASSET_IMAGE_RUN_SCHEMA_VERSION,
    name: "建表 asset_image_run，建索引 asset_image_run_latest，建索引 asset_image_run_active",
    up: (db) => {
      // 一次调用一行：输入是提示词和请求尺寸，输出是落盘后的内容指纹。
      db.exec(`CREATE TABLE IF NOT EXISTS asset_image_run (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          asset_id TEXT NOT NULL,
          worker_id TEXT NOT NULL,
          worker_pid INTEGER NOT NULL CHECK (worker_pid > 0),
          expires_at INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running','completed','failed','cancelled','interrupted','input_changed')),
          model TEXT NOT NULL,
          size TEXT NOT NULL,
          prompt TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          elapsed_ms INTEGER,
          input_tokens INTEGER,
          output_tokens INTEGER,
          failure_json TEXT,
          output_json TEXT,
          dismissed_at TEXT,
          CHECK ((status='running') = (finished_at IS NULL)),
          CHECK ((status='completed') = (output_json IS NOT NULL))
        );
        CREATE INDEX IF NOT EXISTS asset_image_run_latest ON asset_image_run (asset_id, sequence DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS asset_image_run_active ON asset_image_run (asset_id) WHERE status='running';
        PRAGMA user_version=${ASSET_IMAGE_RUN_SCHEMA_VERSION};`);
    },
  },
  {
    to: DRAFT_EXPORT_STATS_SCHEMA_VERSION,
    name: "draft_export_file 加列 words，draft_export_file 加列 placeholders，draft_export_file 删列 pending_count",
    up: (db) => {
      // 字数与待填写数量改由导出件读出；原先按快照章节计的 pending_count 不再使用。
      if (!hasColumn(db, "draft_export_file", "words"))
        db.exec(
          "ALTER TABLE draft_export_file ADD COLUMN words INTEGER CHECK (words IS NULL OR words >= 0)",
        );
      if (!hasColumn(db, "draft_export_file", "placeholders"))
        db.exec(
          "ALTER TABLE draft_export_file ADD COLUMN placeholders INTEGER CHECK (placeholders IS NULL OR placeholders >= 0)",
        );
      if (hasColumn(db, "draft_export_file", "pending_count"))
        db.exec("ALTER TABLE draft_export_file DROP COLUMN pending_count");
      db.exec(`PRAGMA user_version=${DRAFT_EXPORT_STATS_SCHEMA_VERSION}`);
    },
  },
  {
    to: KNOWLEDGE_REFERENCE_SCHEMA_VERSION,
    name: "建表 knowledge_reference",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS knowledge_reference (
          document_id TEXT PRIMARY KEY,
          document_version INTEGER NOT NULL CHECK (document_version > 0),
          title TEXT NOT NULL,
          category TEXT NOT NULL,
          referenced_at TEXT NOT NULL
        );
        PRAGMA user_version=${KNOWLEDGE_REFERENCE_SCHEMA_VERSION};`);
    },
  },
  {
    to: SECTION_KNOWLEDGE_SCHEMA_VERSION,
    name: "建表 dependency_knowledge，建索引 dependency_dep，dependency_knowledge 改名 dependency，删表 dependency",
    up: (db) => {
      // SQLite 改不了 CHECK 约束：按放开后的取值范围重建依赖表，旧记录原样搬过去。
      db.exec(`CREATE TABLE IF NOT EXISTS dependency_knowledge (
          owner_type TEXT NOT NULL CHECK (owner_type IN ('fact_item','section_adoption')),
          owner_id TEXT NOT NULL,
          dep_type TEXT NOT NULL CHECK (dep_type IN ('analysis','fact','knowledge')),
          dep_id TEXT NOT NULL,
          dep_version INTEGER NOT NULL CHECK (dep_version > 0),
          PRIMARY KEY (owner_type, owner_id, dep_type, dep_id)
        );`);
      if (hasTable(db, "dependency"))
        db.exec(
          "INSERT OR IGNORE INTO dependency_knowledge SELECT owner_type,owner_id,dep_type,dep_id,dep_version FROM dependency",
        );
      db.exec("DROP TABLE IF EXISTS dependency");
      db.exec(
        `ALTER TABLE dependency_knowledge RENAME TO dependency;
        CREATE INDEX IF NOT EXISTS dependency_dep ON dependency (dep_type, dep_id);
        PRAGMA user_version=${SECTION_KNOWLEDGE_SCHEMA_VERSION};`,
      );
    },
  },
  {
    to: DRAFT_EXPORT_MODE_SCHEMA_VERSION,
    name: "建表 draft_export_mode，draft_export_mode 改名 draft_export_file，删表 draft_export_file",
    up: (db) => {
      // 唯一键从快照改成「快照 + 类型」：SQLite 改不了约束，只能重建。
      // 旧记录都是草稿，按草稿搬过去，文件不改名。
      db.exec(`CREATE TABLE draft_export_mode (
          sequence INTEGER PRIMARY KEY,
          snapshot_id TEXT NOT NULL REFERENCES draft_export_snapshot(id),
          mode TEXT NOT NULL CHECK (mode IN ('draft','final')),
          sha256 TEXT NOT NULL,
          published_at TEXT NOT NULL,
          words INTEGER CHECK (words IS NULL OR words >= 0),
          placeholders INTEGER CHECK (placeholders IS NULL OR placeholders >= 0),
          UNIQUE (snapshot_id, mode)
        );
          INSERT INTO draft_export_mode
            (sequence, snapshot_id, mode, sha256, published_at, words, placeholders)
          SELECT sequence, snapshot_id, 'draft', sha256, published_at, words, placeholders
          FROM draft_export_file;
          DROP TABLE draft_export_file;
          ALTER TABLE draft_export_mode RENAME TO draft_export_file;
          PRAGMA user_version=${DRAFT_EXPORT_MODE_SCHEMA_VERSION};`);
    },
  },
  {
    to: SINGLE_SCOPE_SCHEMA_VERSION,
    name: "建表 scope_choice_single，scope_choice_single 改名 scope_choice，删表 scope_choice",
    up: (db) => {
      // 单标段（原文没有编号标题）时整份文件即一个范围：scope_id 可为空，用 whole 标记。
      // SQLite 改不了非空约束，只能重建；已有选择原样搬过去。
      db.exec(`CREATE TABLE scope_choice_single (
          revision TEXT PRIMARY KEY,
          scope_id INTEGER REFERENCES bid_scope(id),
          whole INTEGER NOT NULL DEFAULT 0 CHECK (whole IN (0,1)),
          CHECK ((scope_id IS NULL) <> (whole = 0))
        );
        INSERT INTO scope_choice_single(revision,scope_id,whole)
          SELECT revision,scope_id,0 FROM scope_choice;
        DROP TABLE scope_choice;
        ALTER TABLE scope_choice_single RENAME TO scope_choice;
        PRAGMA user_version=${SINGLE_SCOPE_SCHEMA_VERSION};`);
    },
  },
  {
    to: SOURCE_REMOVAL_SCHEMA_VERSION,
    name: "source_file 加列 removed_at",
    up: (db) => {
      if (!hasColumn(db, "source_file", "removed_at"))
        db.exec("ALTER TABLE source_file ADD COLUMN removed_at TEXT");
      db.exec(`PRAGMA user_version=${SOURCE_REMOVAL_SCHEMA_VERSION}`);
    },
  },
  {
    to: TEMPLATE_SCHEMA_VERSION,
    name: "建表 template，建表 template_chapter，建表 template_field，建索引 template_field_chapter，建索引 template_field_name",
    up: (db) => {
      // 投标模板：底稿与边车文件都按版本目录保存，字段值以 template_field 为准。
      db.exec(`CREATE TABLE IF NOT EXISTS template (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES project(id),
          source_kind TEXT NOT NULL,
          source_file_id TEXT,
          docx_path TEXT NOT NULL,
          blank_docx_path TEXT NOT NULL,
          fields_json_path TEXT NOT NULL,
          layout_json_path TEXT,
          chapters_json_path TEXT,
          version INTEGER NOT NULL,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE (project_id, version)
        );
        CREATE TABLE IF NOT EXISTS template_chapter (
          template_id TEXT NOT NULL REFERENCES template(id),
          chapter_id TEXT NOT NULL,
          title TEXT NOT NULL,
          auto_fill INTEGER NOT NULL DEFAULT 1,
          rule_page INTEGER NOT NULL DEFAULT 0,
          heading INTEGER NOT NULL DEFAULT 1,
          start_block INTEGER NOT NULL,
          end_block INTEGER NOT NULL,
          PRIMARY KEY (template_id, chapter_id)
        );
        CREATE TABLE IF NOT EXISTS template_field (
          id TEXT PRIMARY KEY,
          template_id TEXT NOT NULL REFERENCES template(id),
          chapter_id TEXT NOT NULL,
          name TEXT NOT NULL,
          subject TEXT NOT NULL,
          shared_group_key TEXT,
          fill_by TEXT NOT NULL,
          kind TEXT NOT NULL,
          signature INTEGER NOT NULL DEFAULT 0,
          required INTEGER NOT NULL DEFAULT 0,
          instruction TEXT,
          context TEXT,
          options_json TEXT,
          table_id TEXT,
          row_no INTEGER,
          entry_no INTEGER,
          value_json TEXT,
          value_source TEXT,
          status TEXT NOT NULL,
          image_ids_json TEXT,
          unresolved_reason TEXT,
          na_reason TEXT,
          version INTEGER NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS template_field_chapter
          ON template_field(template_id, chapter_id);
        CREATE INDEX IF NOT EXISTS template_field_name
          ON template_field(template_id, name);
        PRAGMA user_version=${TEMPLATE_SCHEMA_VERSION};`);
    },
  },
  {
    to: TEMPLATE_CLASSIFY_SCHEMA_VERSION,
    name: "建表 template_classify_run，建索引 template_classify_run_latest，建索引 template_classify_run_active",
    up: (db) => {
      // 字段分类运行：一次结构化调用，建议按依据指纹判断是否仍然适用。
      db.exec(`CREATE TABLE IF NOT EXISTS template_classify_run (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          template_id TEXT NOT NULL REFERENCES template(id),
          review_key TEXT NOT NULL,
          worker_id TEXT NOT NULL,
          worker_pid INTEGER NOT NULL CHECK (worker_pid > 0),
          expires_at INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running','completed','failed','cancelled','interrupted','input_changed')),
          model TEXT NOT NULL,
          request_json TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          elapsed_ms INTEGER,
          input_tokens INTEGER,
          output_tokens INTEGER,
          failure_json TEXT,
          response_text TEXT,
          applied INTEGER,
          dismissed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS template_classify_run_latest
          ON template_classify_run (sequence DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS template_classify_run_active
          ON template_classify_run (status) WHERE status='running';
        PRAGMA user_version=${TEMPLATE_CLASSIFY_SCHEMA_VERSION};`);
    },
  },
  {
    to: BUSINESS_FILL_SCHEMA_VERSION,
    name: "建表 business_fill_run，建索引 business_fill_run_latest，建索引 business_fill_run_active",
    up: (db) => {
      // 商务回填运行：一次结构化调用，字段值与待复核语义以 template_field 为准。
      db.exec(`CREATE TABLE IF NOT EXISTS business_fill_run (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          template_id TEXT NOT NULL REFERENCES template(id),
          review_key TEXT NOT NULL,
          worker_id TEXT NOT NULL,
          worker_pid INTEGER NOT NULL CHECK (worker_pid > 0),
          expires_at INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running','completed','failed','cancelled','interrupted','input_changed')),
          model TEXT NOT NULL,
          request_json TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          elapsed_ms INTEGER,
          input_tokens INTEGER,
          output_tokens INTEGER,
          failure_json TEXT,
          response_text TEXT,
          applied INTEGER,
          dismissed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS business_fill_run_latest
          ON business_fill_run (sequence DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS business_fill_run_active
          ON business_fill_run (status) WHERE status='running';
        PRAGMA user_version=${BUSINESS_FILL_SCHEMA_VERSION};`);
    },
  },
  {
    to: PRICING_SCHEMA_VERSION,
    name: "建表 pricing_item，建表 pricing_summary，建索引 pricing_item_order",
    up: (db) => {
      // 报价：数字由人工录入，程序负责十进制合计、中文大写与一致性校验。
      db.exec(`CREATE TABLE IF NOT EXISTS pricing_item (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES project(id),
          name TEXT NOT NULL,
          spec TEXT,
          unit TEXT,
          quantity TEXT,
          unit_price TEXT,
          amount_fen INTEGER,
          sort_order INTEGER NOT NULL,
          source TEXT NOT NULL CHECK (source IN ('user','tender','ai')),
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS pricing_item_order
          ON pricing_item (project_id, sort_order);
        CREATE TABLE IF NOT EXISTS pricing_summary (
          project_id TEXT PRIMARY KEY REFERENCES project(id),
          total_amount_fen INTEGER NOT NULL DEFAULT 0,
          total_amount_cn TEXT NOT NULL DEFAULT '零元整',
          currency TEXT NOT NULL DEFAULT 'CNY',
          tax_note TEXT,
          declared_total_fen INTEGER,
          declared_total_cn TEXT,
          confirmed_by_user INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );
        PRAGMA user_version=${PRICING_SCHEMA_VERSION};`);
    },
  },
  {
    to: RULE_TABLE_SCHEMA_VERSION,
    name: "建表 dependency_m，建表 rule_table，建索引 dependency_dep，建索引 rule_table_chapter，删表 dependency",
    up: (db) => {
      // 依赖表要容纳 template_field / rule_table 等 owner，SQLite 改不了 CHECK，重建搬迁。
      db.exec(`CREATE TABLE IF NOT EXISTS dependency_m2 (
          owner_type TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          dep_type TEXT NOT NULL,
          dep_id TEXT NOT NULL,
          dep_version INTEGER NOT NULL CHECK (dep_version > 0),
          PRIMARY KEY (owner_type, owner_id, dep_type, dep_id)
        );`);
      if (hasTable(db, "dependency"))
        db.exec(
          "INSERT OR IGNORE INTO dependency_m2 SELECT owner_type,owner_id,dep_type,dep_id,dep_version FROM dependency",
        );
      db.exec("DROP TABLE IF EXISTS dependency");
      db.exec(`ALTER TABLE dependency_m2 RENAME TO dependency;
        CREATE INDEX IF NOT EXISTS dependency_dep ON dependency (dep_type, dep_id);
        CREATE TABLE IF NOT EXISTS rule_table (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES project(id),
          chapter_node_id TEXT NOT NULL,
          table_key TEXT NOT NULL,
          config_json TEXT NOT NULL,
          result_json TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('draft','confirmed','stale')),
          version INTEGER NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS rule_table_chapter ON rule_table (chapter_node_id);
        PRAGMA user_version=${RULE_TABLE_SCHEMA_VERSION};`);
    },
  },
  {
    to: TENDER_REPORT_SCHEMA_VERSION,
    name: "建表 tender_report",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS tender_report (
          scope_version INTEGER PRIMARY KEY REFERENCES scope_version(version),
          report_json TEXT NOT NULL
        ); PRAGMA user_version=53;`);
    },
  },
  {
    to: SOURCE_ROLE_EXPAND_SCHEMA_VERSION,
    name: "source_file 加列 new_role，source_file 删列 role，source_file 改名 role",
    up: (db) => {
      // SQLite 不能直接修改原角色列的 CHECK 约束。
      db.exec(`ALTER TABLE source_file ADD COLUMN new_role TEXT NOT NULL DEFAULT 'tender'
        CHECK (new_role IN ('tender','addendum','clarification','attachment'));
        UPDATE source_file SET new_role=role;
        ALTER TABLE source_file DROP COLUMN role;
        ALTER TABLE source_file RENAME COLUMN new_role TO role;
        PRAGMA user_version=54;`);
    },
  },
  {
    to: OUTLINE_BACKUP_SCHEMA_VERSION,
    name: "建表 outline_backup",
    up: (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS outline_backup (
          id INTEGER PRIMARY KEY CHECK(id=1), revision TEXT NOT NULL,
          saved_at TEXT NOT NULL, chapters_json TEXT NOT NULL, coverage_json TEXT NOT NULL
        ); PRAGMA user_version=55;`);
    },
  },
  {
    to: TEMPLATE_FIELD_MANUAL_KEYS_SCHEMA_VERSION,
    name: "template_field 加列 manual_keys",
    up: (db) => {
      if (!hasColumn(db, "template_field", "manual_keys")) {
        // 旧版没有逐项记录修改来源，已改过的定义保留现状。
        db.exec(`ALTER TABLE template_field ADD COLUMN manual_keys TEXT NOT NULL DEFAULT '[]';
        UPDATE template_field SET manual_keys='["name","kind","fillBy","signature","required","instruction"]' WHERE version>1;`);
      }
      db.exec("PRAGMA user_version=56");
    },
  },
  {
    to: SERVICE_PERIOD_DECOUPLE_SCHEMA_VERSION,
    name: "project_fact_confirmation 加列 outline_confirmation_ref，project_fact_confirmation 删列 outline_confirmation_id，project_fact_confirmation 改名 outline_confirmation_id",
    up: (db) => {
      if (hasTable(db, "project_fact_confirmation")) {
        const col = db
          .prepare(
            "SELECT \"notnull\" AS required FROM pragma_table_info('project_fact_confirmation') WHERE name='outline_confirmation_id'",
          )
          .get();
        if (col && Number(col.required) === 1) {
          db.exec(`ALTER TABLE project_fact_confirmation ADD COLUMN outline_confirmation_ref TEXT REFERENCES outline_confirmation(id);
        UPDATE project_fact_confirmation SET outline_confirmation_ref=outline_confirmation_id;
        ALTER TABLE project_fact_confirmation DROP COLUMN outline_confirmation_id;
        ALTER TABLE project_fact_confirmation RENAME COLUMN outline_confirmation_ref TO outline_confirmation_id;`);
        }
      }
      db.exec(`PRAGMA user_version=${SERVICE_PERIOD_DECOUPLE_SCHEMA_VERSION}`);
    },
  },
];

export function migrateProject(db: DatabaseSync) {
  db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
  try {
    const version = Number(
      db.prepare("PRAGMA user_version").get()?.user_version,
    );
    for (const step of migrations) {
      if (version < step.to) step.up(db);
    }
    if (
      db.prepare("PRAGMA user_version").get()?.user_version !==
      PROJECT_SCHEMA_VERSION
    ) {
      throw new Error("项目数据库版本不受支持");
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
