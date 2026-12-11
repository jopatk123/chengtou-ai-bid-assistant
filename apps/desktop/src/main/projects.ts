import { readOutlineSelectionFromDatabase } from "./outline-confirmation";
import { readServicePeriodFromDatabase } from "./project-facts";
import { readWritingProgress } from "./section-draft";
import { recoverWorkingCopies } from "./working-range";
import { migrateProject, PROJECT_SCHEMA_VERSION } from "./project-schema";
import { cleanUnpublishedSources, listSources } from "./project-sources";
import { resumeSampleTasks } from "./project-tasks";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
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

export class ProjectStore {
  constructor(private readonly root: string) {}

  create(input: string): ProjectSummary {
    if (typeof input !== "string" || !input.trim())
      throw new Error("请填写项目名称");
    const name = input.trim();
    const id = randomUUID();
    const now = new Date().toISOString();
    mkdirSync(this.root, { recursive: true });
    const staging = mkdtempSync(join(this.root, ".creating-"));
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
      writeFileSync(
        join(staging, "manifest.json"),
        JSON.stringify({ id, name, mode: "technical" }, null, 2),
      );
      const summary = this.read(staging, id);
      renameSync(staging, join(this.root, id));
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
    const folder = join(this.root, id);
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
    return join(this.root, id);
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
    return readdirSync(this.root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && projectId.test(entry.name))
      .map((entry) => entry.name);
  }

  list(): ProjectSummary[] {
    const projects: ProjectSummary[] = [];
    for (const id of this.listProjectIds()) {
      try {
        projects.push(this.read(join(this.root, id), id));
      } catch (error) {
        console.warn("无法读取项目", id, error);
      }
    }
    return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}
