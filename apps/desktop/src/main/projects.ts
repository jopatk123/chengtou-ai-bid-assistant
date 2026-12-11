import { readOutlineSelectionFromDatabase } from "./outline-confirmation";
import { readServicePeriodFromDatabase } from "./project-facts";
import { readWritingProgress } from "./section-draft";
import { recoverWorkingCopies } from "./working-range";
import { migrateProject, PROJECT_SCHEMA_VERSION } from "./project-schema";
import { cleanUnpublishedSources, listSources } from "./project-sources";
import { resumeSampleTasks } from "./project-tasks";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { stepsForMode, type ProjectSummary } from "@chengtou/contracts";

const projectId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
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

/** 清单只记编号、名称和模式；创建、重命名和复制都要让它与数据库一致。 */
function writeManifest(folder: string, id: string, name: string, mode: string) {
  writeFileSync(
    join(folder, "manifest.json"),
    JSON.stringify({ id, name, mode }, null, 2),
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
        if (!found.has(id)) found.set(id, folder);
    return [...found].map(([id, folder]) => ({ id, folder }));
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

  /** 从用户选定的文件夹打开已有项目，并记住它的位置。 */
  openFromFolder(folder: string): ProjectSummary {
    this.registry();
    const id = readProjectId(folder);
    const summary = this.read(folder, id);
    this.register(id, folder);
    return summary;
  }

  create(input: string, location?: string): ProjectSummary {
    if (typeof input !== "string" || !input.trim())
      throw new Error("请填写项目名称");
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
        db.prepare(
          "INSERT INTO project VALUES (?, ?, 'technical', 'active', ?, ?)",
        ).run(id, name, now, now);
        const addStep = db.prepare(
          "INSERT INTO step_state VALUES (?, ?, 'not_started')",
        );
        for (const step of stepsForMode("technical")) addStep.run(id, step);
        db.exec("COMMIT");
        migrateProject(db);
      } finally {
        db.close();
      }
      writeManifest(staging, id, name, "technical");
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
      if (!row || row.mode !== "technical") throw new Error("项目记录无效");
      const steps = Object.fromEntries(
        db
          .prepare("SELECT step_key,status FROM step_state WHERE project_id=?")
          .all(id)
          .map((row) => [row.step_key, row.status]),
      );
      // Older projects remain visible in the list before open() migrates them.
      if (version === PROJECT_SCHEMA_VERSION) {
        const outline = readOutlineSelectionFromDatabase(db);
        if (outline.needsReview) steps.outline = "stale";
        else if (outline.confirmation) steps.outline = "completed";
        else if (outline.review?.chapters.length)
          steps.outline = outline.review.blockingScoreIds.length
            ? "in_progress"
            : "awaiting_confirmation";
        const service = readServicePeriodFromDatabase(db, outline);
        if (service.needsReview) steps.facts = "stale";
        else if (service.confirmation) steps.facts = "completed";
        else if (service.review.status === "ready")
          steps.facts = "awaiting_confirmation";
        else if (service.review.status !== "outline_required")
          steps.facts = "in_progress";
        steps.writing = readWritingProgress(db, outline, service);
      }
      return {
        id,
        name: String(row.name),
        mode: "technical",
        archived: row.status === "archived",
        updatedAt: String(row.updated_at),
        steps,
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
    if (existsSync(folder)) return folder;
    const registered = this.registryFile
      ? readRegistry(this.registryFile).find((entry) => entry.id === id)
      : undefined;
    if (!registered) throw new Error("项目目录不存在");
    return registered.folder;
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
      db.exec("COMMIT");
      writeManifest(folder, id, trimmed, String(row.mode));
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
