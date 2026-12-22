import { factPendingReview } from "@chengtou/contracts";
import { readKnowledgeUsage } from "./modules/library/knowledge-usage";
import { readOutlineSelectionFromDatabase } from "./modules/outline/outline-confirmation";
import { readFactSheetFromDatabase } from "./modules/facts/fact-sheet";
import { readServicePeriodFromDatabase } from "./modules/facts/project-facts";
import {
  readBusinessExportProgress,
  readBusinessWritingProgress,
} from "./modules/business/business-progress";
import { readExportProgress } from "./modules/export/draft-export";
import { readWritingProgress } from "./modules/writing/section-draft";
import { recoverWorkingCopies } from "./modules/project/working-range";
import {
  copyProjectFiles,
  reassignProjectIdentity,
  snapshotDatabase,
} from "./project-copy";
import { writeManifest } from "./modules/project/project-manifest";
import { migrateProject, PROJECT_SCHEMA_VERSION } from "./project-schema";
import {
  cleanUnpublishedSources,
  listSources,
} from "./modules/ingest/project-sources";
import { resumeSampleTasks } from "./modules/project/project-tasks";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  stepsForMode,
  WORK_MODES,
  type ModeSwitchImpact,
  type OpenFolderResult,
  type ProjectSummary,
  type StepKey,
  type WorkMode,
} from "@chengtou/contracts";

const projectId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** 工作模式在库里是 TEXT，读写都以契约的枚举为准，避免静默接受未知值。 */
function readWorkMode(value: unknown): WorkMode {
  const mode = WORK_MODES.find((candidate) => candidate === value);
  if (!mode) throw new Error("项目记录的工作模式无效");
  return mode;
}
const folders = [
  "sources/originals",
  "sources/normalized",
  "sources/working",
  "sections/versions",
  "sections/candidates",
  "assets",
  "template",
  "exports",
  "failures",
  "logs/tasks",
  "logs/ai",
  "openxml-jobs",
];

/** 默认目录之外的项目：编号与文件夹的对应关系记在本机，供列表和打开时查找。 */
type RegisteredProject = { id: string; folder: string };

function readRegistry(file: string): RegisteredProject[] {
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(parsed)) return [];
    return (parsed as unknown[]).flatMap((entry) => {
      if (typeof entry !== "object" || entry === null) return [];
      const { id, folder } = entry as Record<string, unknown>;
      return typeof id === "string" &&
        typeof folder === "string" &&
        projectId.test(id)
        ? [{ id, folder }]
        : [];
    });
  } catch {
    return [];
  }
}

function writeRegistry(file: string, projects: RegisteredProject[]) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + ".tmp", JSON.stringify(projects, null, 2));
  renameSync(file + ".tmp", file);
}

/** 复制目标不能落在项目文件夹内部，否则拷贝会把自己套进去。 */
function isInside(folder: string, candidate: string) {
  const rest = relative(realpathSync(folder), realpathSync(candidate));
  return (
    rest === "" ||
    (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest))
  );
}

const NOT_PROJECT_FOLDER = "所选文件夹不是项目目录";

/** 读出文件夹里项目的编号；不是本程序的项目目录时统一报错。 */
function readProjectId(folder: string): string {
  const file = join(folder, "project.db");
  if (!existsSync(file)) throw new Error(NOT_PROJECT_FOLDER);
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.exec("BEGIN");
    const row = db.prepare("SELECT id FROM project LIMIT 1").get();
    const id = row ? String(row.id) : "";
    if (!projectId.test(id)) throw new Error(NOT_PROJECT_FOLDER);
    return id;
  } catch {
    throw new Error(NOT_PROJECT_FOLDER);
  } finally {
    db?.close();
  }
}

export class ProjectStore {
  constructor(
    private readonly root: string,
    private readonly registryFile?: string,
    private readonly trashRoot?: string,
  ) {}

  /** 默认目录里的项目，加上用户自选位置或从文件夹打开的项目。 */
  private known(): RegisteredProject[] {
    const found = new Map<string, string>();
    if (existsSync(this.root))
      for (const entry of readdirSync(this.root, { withFileTypes: true }))
        if (entry.isDirectory() && projectId.test(entry.name))
          found.set(entry.name, join(this.root, entry.name));
    if (this.registryFile)
      for (const { id, folder } of readRegistry(this.registryFile))
        if (!found.has(id) || existsSync(folder)) found.set(id, folder);
    return [...found].map(([id, folder]) => ({ id, folder }));
  }

  knowledgeUsage(documentId: unknown) {
    return readKnowledgeUsage(this.known(), documentId);
  }

  private registry(): string {
    if (!this.registryFile) throw new Error("当前不支持自定义保存位置");
    return this.registryFile;
  }

  private register(id: string, folder: string) {
    const file = this.registry();
    const entries = readRegistry(file);
    writeRegistry(
      file,
      entries.some((entry) => entry.id === id)
        ? entries.map((entry) => (entry.id === id ? { id, folder } : entry))
        : [...entries, { id, folder }],
    );
  }

  private unregister(id: string) {
    if (!this.registryFile) return;
    const entries = readRegistry(this.registryFile);
    if (!entries.some((entry) => entry.id === id)) return;
    writeRegistry(
      this.registryFile,
      entries.filter((entry) => entry.id !== id),
    );
  }

  /**
   * 从用户选定的文件夹打开已有项目，并记住它的位置。
   * 编号与仍在别处的项目重复时说明这是手工复制的副本，交给调用方决定是否换编号。
   */
  openFromFolder(folder: string): OpenFolderResult {
    this.registry();
    const id = readProjectId(folder);
    const clash = this.hasFolderConflict(id, folder);
    if (clash)
      return { kind: "conflict", folder, name: this.read(folder, id).name };
    const summary = this.read(folder, id);
    if (
      !this.known().some((entry) => entry.id === id && existsSync(entry.folder))
    )
      this.register(
        id,
        lstatSync(folder).isSymbolicLink() ? realpathSync(folder) : folder,
      );
    return { kind: "opened", project: summary };
  }

  private hasFolderConflict(id: string, folder: string): boolean {
    const known = this.known().find((entry) => entry.id === id);
    return (
      !!known &&
      existsSync(known.folder) &&
      realpathSync(known.folder) !== realpathSync(folder)
    );
  }

  /** 手工复制的文件夹编号重复：改用新编号作为副本打开，并记住它的位置。 */
  openFolderAsCopy(folder: string): ProjectSummary {
    this.registry();
    if (lstatSync(folder).isSymbolicLink()) folder = realpathSync(folder);
    const id = readProjectId(folder);
    if (!this.hasFolderConflict(id, folder))
      throw new Error("所选文件夹没有项目编号冲突");
    const name = `${this.read(folder, id).name} 副本`;
    const copyId = randomUUID();
    reassignProjectIdentity(folder, copyId, name, new Date().toISOString());
    // 默认目录按文件夹名找项目，落在其中且仍用旧编号命名的副本同步改名。
    const inRoot =
      existsSync(this.root) &&
      realpathSync(dirname(folder)) === realpathSync(this.root);
    if (!inRoot || !projectId.test(basename(folder))) {
      this.register(copyId, folder);
      return this.read(folder, copyId);
    }
    const target = join(this.root, copyId);
    renameSync(folder, target);
    return this.read(target, copyId);
  }

  /** 应用内复制：数据库取一致性快照，其余文件整份拷贝，副本换新编号后独立可开（FR-PRJ-10）。 */
  copy(id: string, location?: string): ProjectSummary {
    const source = this.projectFolder(id);
    const original = this.read(source, id);
    if (location !== undefined) {
      this.registry();
      if (!existsSync(location) || !statSync(location).isDirectory())
        throw new Error("保存位置不存在或不是文件夹");
    }
    const parent = location ?? this.root;
    mkdirSync(parent, { recursive: true });
    if (isInside(source, parent))
      throw new Error("保存位置不能放在项目文件夹内部");
    const copyId = randomUUID();
    const staging = mkdtempSync(join(parent, ".copying-"));
    try {
      copyProjectFiles(source, staging);
      snapshotDatabase(source, join(staging, "project.db"));
      reassignProjectIdentity(
        staging,
        copyId,
        `${original.name} 副本`,
        new Date().toISOString(),
      );
      const summary = this.read(staging, copyId);
      const folder = join(parent, copyId);
      renameSync(staging, folder);
      if (location !== undefined) this.register(copyId, folder);
      return summary;
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }

  create(
    input: string,
    location?: string,
    mode: WorkMode = "technical",
  ): ProjectSummary {
    if (typeof input !== "string" || !input.trim())
      throw new Error("请填写项目名称");
    const workMode = readWorkMode(mode);
    if (location !== undefined) {
      this.registry();
      if (!existsSync(location) || !statSync(location).isDirectory())
        throw new Error("保存位置不存在或不是文件夹");
    }
    const name = input.trim();
    const id = randomUUID();
    const now = new Date().toISOString();
    const parent = location ?? this.root;
    mkdirSync(parent, { recursive: true });
    const staging = mkdtempSync(join(parent, ".creating-"));
    try {
      for (const folder of folders)
        mkdirSync(join(staging, folder), { recursive: true });
      const db = new DatabaseSync(join(staging, "project.db"));
      try {
        db.exec(`PRAGMA journal_mode=WAL;
          PRAGMA foreign_keys=ON;
          PRAGMA busy_timeout=5000;
          BEGIN;
          CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
          CREATE TABLE step_state (project_id TEXT NOT NULL REFERENCES project(id), step_key TEXT NOT NULL, status TEXT NOT NULL, PRIMARY KEY(project_id, step_key));
          PRAGMA user_version=1;`);
        db.prepare("INSERT INTO project VALUES (?, ?, ?, 'active', ?, ?)").run(
          id,
          name,
          workMode,
          now,
          now,
        );
        const addStep = db.prepare(
          "INSERT INTO step_state VALUES (?, ?, 'not_started')",
        );
        for (const step of stepsForMode(workMode)) addStep.run(id, step);
        db.exec("COMMIT");
        migrateProject(db);
      } finally {
        db.close();
      }
      writeManifest(staging, id, name, workMode);
      const summary = this.read(staging, id);
      const folder = join(parent, id);
      renameSync(staging, folder);
      if (location !== undefined) this.register(id, folder);
      return summary;
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }

  private read(folder: string, id: string): ProjectSummary {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    try {
      db.exec("BEGIN");
      const version = db.prepare("PRAGMA user_version").get()?.user_version;
      if (
        typeof version !== "number" ||
        version < 1 ||
        version > PROJECT_SCHEMA_VERSION
      )
        throw new Error("项目数据库版本不受支持");
      const row = db
        .prepare(
          "SELECT name, mode, status, updated_at FROM project WHERE id=?",
        )
        .get(id);
      if (!row) throw new Error("项目记录无效");
      const mode = readWorkMode(row.mode);
      // 离开模式时步骤状态仍在库里，读出时按当前模式过滤：恢复模式后原状态重新可见。
      const visible = new Set<StepKey>(stepsForMode(mode));
      const steps = Object.fromEntries(
        db
          .prepare("SELECT step_key,status FROM step_state WHERE project_id=?")
          .all(id)
          .filter((step) => visible.has(step.step_key as StepKey))
          .map((step) => [step.step_key, step.status]),
      ) as ProjectSummary["steps"];
      let blockingScoreCount = 0;
      // Older projects remain visible in the list before open() migrates them.
      if (version === PROJECT_SCHEMA_VERSION) {
        const outline = readOutlineSelectionFromDatabase(db);
        // 目录状态只在当前模式仍展示该步骤时回写，避免独立商务标读出已隐藏的目录。
        if (visible.has("outline")) {
          blockingScoreCount = outline.review?.blockingScoreIds.length ?? 0;
          if (outline.needsReview) steps.outline = "stale";
          else if (outline.confirmation) steps.outline = "completed";
          else if (outline.review?.chapters.length)
            steps.outline = outline.review.blockingScoreIds.length
              ? "in_progress"
              : "awaiting_confirmation";
        }
        const service = readServicePeriodFromDatabase(db);
        const sheet = readFactSheetFromDatabase(db);
        // 事实表为空时不要求确认；一旦有条目，确认版本落后即待确认或待复核。
        const sheetPending =
          sheet.items.length > 0 &&
          (sheet.confirmedVersion !== sheet.version ||
            sheet.items.some((item) =>
              factPendingReview(item, sheet.defaultStrategy),
            ));
        if (service.needsReview || sheet.needsReview) steps.facts = "stale";
        else if (service.confirmation && !sheetPending)
          steps.facts = "completed";
        else if (
          service.review.status === "ready" ||
          service.review.status === "ambiguous" ||
          sheetPending
        )
          steps.facts = "awaiting_confirmation";
        else if (service.review.status === "not_found")
          steps.facts = "in_progress";
        steps.writing =
          mode === "business"
            ? readBusinessWritingProgress(db)
            : readWritingProgress(db, outline, service);
        steps.export =
          mode === "business"
            ? readBusinessExportProgress(db, folder)
            : readExportProgress(
                db,
                folder,
                String(row.name),
                outline,
                service,
              );
      }
      return {
        id,
        name: String(row.name),
        mode,
        archived: row.status === "archived",
        updatedAt: String(row.updated_at),
        steps,
        ...(blockingScoreCount ? { blockingScoreCount } : {}),
        lastStep: "import",
        tenderNo: "",
        purchaser: "",
      };
    } finally {
      db.close();
    }
  }

  open(id: string): ProjectSummary | null {
    if (typeof id !== "string" || !projectId.test(id)) return null;
    const folder = this.projectFolder(id);
    const project = this.read(folder, id);
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      const upgrading =
        db.prepare("PRAGMA user_version").get()?.user_version !==
        PROJECT_SCHEMA_VERSION;
      migrateProject(db);
      cleanUnpublishedSources(db, folder);
      recoverWorkingCopies(db, folder);
      resumeSampleTasks(db, folder);
      return upgrading ? this.read(folder, id) : project;
    } finally {
      db.close();
    }
  }

  projectFolder(id: string) {
    if (typeof id !== "string" || !projectId.test(id))
      throw new Error("项目编号无效");
    const folder = join(this.root, id);
    const registered = this.registryFile
      ? readRegistry(this.registryFile).find((entry) => entry.id === id)
      : undefined;
    if (registered && existsSync(registered.folder)) return registered.folder;
    if (existsSync(folder)) return folder;
    throw new Error("项目目录不存在");
  }

  /**
   * 切换模式前的影响说明（FR-PRJ 模式切换规则）：只读。
   * 活动任务数由调用方补上，只有主进程知道各个运行器的状态。
   */
  previewModeSwitch(
    id: string,
    mode: WorkMode,
  ): Omit<ModeSwitchImpact, "activeTasks"> {
    const target = readWorkMode(mode);
    const db = new DatabaseSync(join(this.projectFolder(id), "project.db"), {
      readOnly: true,
    });
    try {
      const row = db.prepare("SELECT mode FROM project WHERE id=?").get(id);
      if (!row) throw new Error("项目记录无效");
      const current = readWorkMode(row.mode);
      const currentSteps = stepsForMode(current);
      const targetSteps = stepsForMode(target);
      return {
        current,
        target,
        addedSteps: targetSteps.filter((step) => !currentSteps.includes(step)),
        hiddenSteps: currentSteps.filter((step) => !targetSteps.includes(step)),
        disablesExpansion: target === "business",
      };
    } finally {
      db.close();
    }
  }

  /**
   * 切换模式并重算步骤集合（FR-PRJ 模式切换规则）。
   * 不删除任何数据：离开模式的步骤状态留在 `step_state`，由 `read` 按当前模式隐藏。
   * 新增步骤写入「未开始」；已有步骤保留原状态，恢复模式时按原状态重新生效。
   */
  switchMode(id: string, mode: WorkMode): ProjectSummary {
    const target = readWorkMode(mode);
    const folder = this.projectFolder(id);
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      db.exec(
        "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
      );
      const row = db
        .prepare("SELECT name, mode FROM project WHERE id=?")
        .get(id);
      if (!row) throw new Error("项目记录无效");
      if (readWorkMode(row.mode) !== target) {
        const now = new Date().toISOString();
        db.prepare("UPDATE project SET mode=?,updated_at=? WHERE id=?").run(
          target,
          now,
          id,
        );
        const addStep = db.prepare(
          "INSERT OR IGNORE INTO step_state VALUES (?, ?, 'not_started')",
        );
        for (const step of stepsForMode(target)) addStep.run(id, step);
        writeManifest(folder, id, String(row.name), target);
      }
      db.exec("COMMIT");
    } finally {
      db.close();
    }
    return this.read(folder, id);
  }

  /** 重命名只改名称和最后修改时间，文件夹与编号不变（FR-PRJ-03）。 */
  rename(id: string, name: string): void {
    if (typeof name !== "string" || !name.trim())
      throw new Error("请填写项目名称");
    const folder = this.projectFolder(id);
    const trimmed = name.trim();
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      db.exec("BEGIN IMMEDIATE");
      const result = db
        .prepare("UPDATE project SET name=?,updated_at=? WHERE id=?")
        .run(trimmed, new Date().toISOString(), id);
      const row = db.prepare("SELECT mode FROM project WHERE id=?").get(id);
      if (!result.changes || !row) throw new Error("项目记录无效");
      writeManifest(folder, id, trimmed, String(row.mode));
      db.exec("COMMIT");
    } finally {
      db.close();
    }
  }

  /** 归档只改状态，文件夹不动，仍可打开（FR-PRJ-10）。 */
  archive(id: string, archived: boolean): void {
    const folder = this.projectFolder(id);
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      db.exec("BEGIN IMMEDIATE");
      const result = db
        .prepare("UPDATE project SET status=? WHERE id=?")
        .run(archived ? "archived" : "active", id);
      if (!result.changes) throw new Error("项目记录无效");
      db.exec("COMMIT");
    } finally {
      db.close();
    }
  }

  /**
   * 移入回收站：整个文件夹移到回收站目录，不永久删除，也不改状态（FR-PRJ-11）。
   * 把文件夹移回项目目录后可以重新打开。
   */
  remove(id: string, confirm: boolean): void {
    if (!confirm) throw new Error("移入回收站前需要二次确认");
    if (!this.trashRoot) throw new Error("当前不支持回收站");
    const folder = this.projectFolder(id);
    mkdirSync(this.trashRoot, { recursive: true });
    const target = join(this.trashRoot, id);
    if (existsSync(target))
      throw new Error("回收站中已有同名项目，请先移走后再试");
    try {
      renameSync(folder, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EXDEV")
        throw new Error("项目与回收站不在同一磁盘，无法移入回收站", {
          cause: error,
        });
      throw error;
    }
    this.unregister(id);
  }

  sources(id: string) {
    const db = new DatabaseSync(join(this.projectFolder(id), "project.db"), {
      readOnly: true,
    });
    try {
      return listSources(db);
    } finally {
      db.close();
    }
  }

  listProjectIds(): string[] {
    mkdirSync(this.root, { recursive: true });
    return this.known().map(({ id }) => id);
  }

  list(): ProjectSummary[] {
    const projects: ProjectSummary[] = [];
    for (const { id, folder } of this.known()) {
      try {
        projects.push(this.read(folder, id));
      } catch (error) {
        console.warn("无法读取项目", id, error);
      }
    }
    return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}
