import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { libraryPath } from "../library/library-location";
import { withKnowledgeVersions } from "../library/knowledge-versions";
import { lockedVersion } from "../analysis/analysis-results";
import { hasTable } from "../../infra/db/table-columns";

type Row = Record<string, SQLOutputValue>;

/** 依赖方类型；V44 起 dep_type 无 CHECK，owner_type 的 CHECK 也随重建放开。 */
export type DependencyOwnerType =
  "fact_item" | "section_adoption" | "template_field" | "rule_table";

/** 上游类型；V52 起依赖表不再用 CHECK 限定取值范围。 */
export type DependencyType =
  | "analysis"
  | "fact"
  | "knowledge"
  | "template"
  | "score"
  | "outline"
  | "strategy";

/** 知识文档当前版号；资料库不在项目库里，由调用方提供查询。 */
export type KnowledgeVersionLookup = (documentId: string) => number | null;

export type DependencyUpstream = { knowledgeVersion?: KnowledgeVersionLookup };

export type DependencyOwner = { type: DependencyOwnerType; id: string };

/** `owner` 是待复核的下游，`dep` 是它生成或确认时引用的上游及当时的版本。 */
export type DependencyRef = {
  type: DependencyType;
  id: string;
  version: number;
};

/**
 * 上游当前的版本；上游已不存在、解析出错或不属于当前锁定范围时为 `null`。
 * 各类型的当前版本口径只在这里写全。
 */
export function currentDependencyVersion(
  db: DatabaseSync,
  dep: { type: DependencyType; id: string },
  upstream?: DependencyUpstream,
): number | null {
  // 知识在资料库里，文档删除或索引未完成时视为不可用。
  if (dep.type === "knowledge") {
    const version = upstream?.knowledgeVersion
      ? upstream.knowledgeVersion(dep.id)
      : withKnowledgeVersions(libraryPath(), (lookup) => lookup(dep.id));
    if (!version || !hasTable(db, "knowledge_reference")) return null;
    const reference = db
      .prepare(
        "SELECT document_version FROM knowledge_reference WHERE document_id=?",
      )
      .get(dep.id);
    return reference?.document_version === version ? version : null;
  }
  if (dep.type === "fact") {
    const row = db
      .prepare("SELECT version FROM fact_item WHERE id=?")
      .get(dep.id);
    if (!row) return null;
    // 正文可通过已确认事实间接引用知识。原件变更后，旧事实不再提供有效版本。
    const knowledge = readDependencies(db, {
      type: "fact_item",
      id: dep.id,
    }).filter((ref) => ref.type === "knowledge");
    return dependenciesAreCurrent(db, knowledge, upstream)
      ? Number(row.version)
      : null;
  }
  if (dep.type === "template") {
    if (!hasTable(db, "template")) return null;
    const row = db
      .prepare("SELECT version FROM template ORDER BY version DESC LIMIT 1")
      .get();
    return row ? Number(row.version) : null;
  }
  // 策略版本口径随对应功能落地后接入；目录与评分已供规则表使用。
  if (dep.type === "strategy") return null;
  if (dep.type === "outline") {
    if (!hasTable(db, "outline_confirmation") || dep.id !== "selection")
      return null;
    const row = db
      .prepare(
        "SELECT sequence FROM outline_confirmation ORDER BY sequence DESC LIMIT 1",
      )
      .get();
    return row ? Number(row.sequence) : null;
  }
  if (dep.type === "score") {
    if (dep.id !== "techRequirements") return null;
    const scope = lockedVersion(db);
    const row = db
      .prepare(
        "SELECT version,scope_version,error FROM analysis_result WHERE item_key=? ORDER BY version DESC LIMIT 1",
      )
      .get(dep.id);
    if (!row || scope === null) return null;
    if (Number(row.scope_version) !== scope || row.error !== null) return null;
    return Number(row.version);
  }
  const scope = lockedVersion(db);
  const row = db
    .prepare(
      "SELECT version,scope_version,error FROM analysis_result WHERE item_key=? ORDER BY version DESC LIMIT 1",
    )
    .get(dep.id);
  if (!row || scope === null) return null;
  if (Number(row.scope_version) !== scope || row.error !== null) return null;
  return Number(row.version);
}

function depKey(dep: { type: DependencyType; id: string }) {
  return `${dep.type}\u0000${dep.id}`;
}

/** 调用方须已在写事务内；同一 owner 的依赖整体替换。 */
export function replaceDependencies(
  db: DatabaseSync,
  owner: DependencyOwner,
  deps: readonly DependencyRef[],
): void {
  db.prepare("DELETE FROM dependency WHERE owner_type=? AND owner_id=?").run(
    owner.type,
    owner.id,
  );
  const insert = db.prepare(
    "INSERT INTO dependency (owner_type,owner_id,dep_type,dep_id,dep_version) VALUES (?,?,?,?,?)",
  );
  for (const dep of deps)
    insert.run(owner.type, owner.id, dep.type, dep.id, dep.version);
}

/** 调用方须已在写事务内；owner 本身被删除时一并清掉它的依赖记录。 */
export function dropDependencies(
  db: DatabaseSync,
  ownerType: DependencyOwnerType,
  ownerIds: readonly string[],
): void {
  if (!hasTable(db, "dependency")) return;
  const remove = db.prepare(
    "DELETE FROM dependency WHERE owner_type=? AND owner_id=?",
  );
  for (const id of ownerIds) remove.run(ownerType, id);
}

/** 某个 owner 记录的全部依赖；旧项目库没有这张表时为空。 */
export function readDependencies(
  db: DatabaseSync,
  owner: DependencyOwner,
): DependencyRef[] {
  if (!hasTable(db, "dependency")) return [];
  const rows = db
    .prepare(
      "SELECT dep_type,dep_id,dep_version FROM dependency WHERE owner_type=? AND owner_id=?",
    )
    .all(owner.type, owner.id) as Row[];
  return rows.map((row) => ({
    type: String(row.dep_type) as DependencyType,
    id: String(row.dep_id),
    version: Number(row.dep_version),
  }));
}

/** 一组依赖是否仍与上游当前版本一致；上游不可用同样视为不一致。 */
export function dependenciesAreCurrent(
  db: DatabaseSync,
  deps: readonly DependencyRef[],
  upstream?: DependencyUpstream,
): boolean {
  return deps.every(
    (dep) => currentDependencyVersion(db, dep, upstream) === dep.version,
  );
}

/** 上游版本已变或上游已不可用的 owner；读取时据此推导待复核。 */
export function staleOwners(
  db: DatabaseSync,
  ownerType: DependencyOwnerType,
  upstream?: DependencyUpstream,
): string[] {
  if (!hasTable(db, "dependency")) return [];
  const rows = db
    .prepare(
      "SELECT owner_id,dep_type,dep_id,dep_version FROM dependency WHERE owner_type=?",
    )
    .all(ownerType);
  const versions = new Map<string, number | null>();
  const stale = new Set<string>();
  for (const row of rows as Row[]) {
    const dep = {
      type: String(row.dep_type) as DependencyType,
      id: String(row.dep_id),
    };
    const key = depKey(dep);
    if (!versions.has(key))
      versions.set(key, currentDependencyVersion(db, dep, upstream));
    if (versions.get(key) !== Number(row.dep_version))
      stale.add(String(row.owner_id));
  }
  return [...stale];
}

/** 单个 owner 按当前上游重新记录依赖，供「按当前上游复核」入口使用。 */
export function rebaseOwnerDependencies(
  db: DatabaseSync,
  owner: DependencyOwner,
  upstream?: DependencyUpstream,
): void {
  if (!hasTable(db, "dependency")) return;
  const next = readDependencies(db, owner)
    .map((dep) => ({
      ...dep,
      version: currentDependencyVersion(db, dep, upstream),
    }))
    .filter(
      (dep): dep is DependencyRef => dep.version !== null && dep.version > 0,
    );
  replaceDependencies(db, owner, next);
}

/**
 * 人工确认即按当前上游重新记录依赖；上游已不可用时解除这条依赖，
 * 表示该对象已由人工接管，不再随上游复核。
 */
export function rebaseDependencies(
  db: DatabaseSync,
  ownerType: DependencyOwnerType,
  upstream?: DependencyUpstream,
): void {
  if (!hasTable(db, "dependency")) return;
  const rows = db
    .prepare(
      "SELECT owner_id,dep_type,dep_id FROM dependency WHERE owner_type=?",
    )
    .all(ownerType) as Row[];
  const update = db.prepare(
    "UPDATE dependency SET dep_version=? WHERE owner_type=? AND owner_id=? AND dep_type=? AND dep_id=?",
  );
  const remove = db.prepare(
    "DELETE FROM dependency WHERE owner_type=? AND owner_id=? AND dep_type=? AND dep_id=?",
  );
  const versions = new Map<string, number | null>();
  for (const row of rows) {
    const dep = {
      type: String(row.dep_type) as DependencyType,
      id: String(row.dep_id),
    };
    const key = depKey(dep);
    if (!versions.has(key))
      versions.set(key, currentDependencyVersion(db, dep, upstream));
    const version = versions.get(key) ?? null;
    const ownerId = String(row.owner_id);
    if (version === null) remove.run(ownerType, ownerId, dep.type, dep.id);
    else update.run(version, ownerType, ownerId, dep.type, dep.id);
  }
}
