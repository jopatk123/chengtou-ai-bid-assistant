import type {
  PersonCandidate,
  PersonRequirement,
  PersonRequirementStatus,
  SavePersonRequirementRequest,
  SavePersonRequirementResult,
} from "@chengtou/contracts";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Plus, TriangleAlert, UserCheck } from "lucide-react";
import { useState } from "react";
import { Badge, type Tone } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { DataTable } from "../../../../components/DataTable";
import { Dialog } from "../../../../components/Dialog";
import { Field, Input } from "../../../../components/Input";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { factDraftOptions } from "../../../../queries/factDraft";
import {
  personSuggestion,
  suggestPersonAssignments,
  type PersonAssignmentSuggestion,
} from "./personSuggestion";
import { factSheetOptions } from "../../../../queries/factSheet";
import {
  personCandidatesOptions,
  personSelectionOptions,
} from "../../../../queries/personSelection";

const TEXTAREA =
  "w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-sm text-fg";

const STATUS_META: Record<
  PersonRequirementStatus,
  { label: string; tone: Tone }
> = {
  unselected: { label: "未选定", tone: "pending" },
  selected: { label: "已选定", tone: "done" },
  employee_missing: { label: "员工已删除", tone: "failed" },
  employee_changed: { label: "资料已变更", tone: "stale" },
  mismatch: { label: "不再符合要求", tone: "failed" },
};

const INVALID_MESSAGE: Record<
  Extract<SavePersonRequirementResult, { status: "invalid" }>["reason"],
  string
> = {
  malformed: "保存请求无效，请重试。",
  name_required: "请填写角色名称。",
  field_too_long: "填写内容超出长度限制。",
  number_invalid: "最低工作年限需为不小于 0 的整数。",
  list_invalid: "证书数量或长度超出上限。",
  duplicate_role: "该角色已有人员要求，请直接编辑它。",
};

type Draft = {
  id?: string;
  role: string;
  certificates: string;
  titleKeyword: string;
  minYears: string;
  note: string;
};

function emptyDraft(): Draft {
  return {
    role: "",
    certificates: "",
    titleKeyword: "",
    minYears: "",
    note: "",
  };
}

function draftOf(requirement: PersonRequirement): Draft {
  return {
    id: requirement.id,
    role: requirement.role,
    certificates: requirement.certificates.join("，"),
    titleKeyword: requirement.titleKeyword ?? "",
    minYears: requirement.minYears === null ? "" : String(requirement.minYears),
    note: requirement.note ?? "",
  };
}

function toRequest(draft: Draft): SavePersonRequirementRequest {
  return {
    ...(draft.id ? { id: draft.id } : {}),
    role: draft.role,
    certificates: draft.certificates
      .split(/[,，]/)
      .map((item) => item.trim())
      .filter(Boolean),
    titleKeyword: draft.titleKeyword.trim() || null,
    minYears: draft.minYears.trim() ? Number(draft.minYears) : null,
    note: draft.note.trim() || null,
  };
}

function assignmentBanner(
  assignment: PersonAssignmentSuggestion | null,
  ready: boolean,
  top: PersonCandidate | undefined,
) {
  if (assignment?.kept) {
    const name = assignment.candidate?.name ?? "已选人员";
    return `当前选定 ${name} · ${assignment.reasons.join("；")}`;
  }
  if (assignment?.candidate?.matches) {
    return `推荐 ${assignment.candidate.name} · ${assignment.reasons.join("；")}`;
  }
  if (ready) return "暂无符合已录入条件且未被其他岗位占用的员工";
  if (top?.matches) {
    return `推荐 ${top.name} · 符合已录入条件，优先同岗位及经验较长者`;
  }
  return "暂无符合已录入条件的员工";
}

function qualificationText(requirement: PersonRequirement): string {
  const parts = [
    requirement.certificates.length
      ? `证书：${requirement.certificates.join("、")}`
      : null,
    requirement.titleKeyword ? `职称含「${requirement.titleKeyword}」` : null,
    requirement.minYears === null ? null : `年限≥${requirement.minYears} 年`,
  ].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join("；") : "无附加要求";
}

function CandidateRow({
  candidate,
  pending,
  recommended,
  onSelect,
}: {
  candidate: PersonCandidate;
  pending: boolean;
  recommended: boolean;
  onSelect: (employeeId: string) => void;
}) {
  return (
    <li className="flex items-start gap-3 border-t border-line p-3 first:border-t-0">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-fg">{candidate.name}</span>
          {candidate.role && <Badge tone="accent">{candidate.role}</Badge>}
          {recommended && <Badge tone="accent">推荐</Badge>}
          {candidate.matches ? (
            <Badge tone="done">符合要求</Badge>
          ) : (
            <Badge tone="failed">不符合要求</Badge>
          )}
        </div>
        <p className="text-xs text-fg-muted">
          {[
            candidate.title,
            candidate.education,
            candidate.major,
            candidate.yearsExperience === null
              ? null
              : `${candidate.yearsExperience} 年`,
            candidate.certificates.length
              ? candidate.certificates.join("、")
              : null,
          ]
            .filter((part): part is string => Boolean(part))
            .join(" · ") || "未填写职称、学历、专业、年限和证书"}
        </p>
        {!candidate.matches && (
          <ul className="text-xs text-failed-fg">
            {candidate.gaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        )}
      </div>
      <Button
        size="sm"
        variant="primary"
        disabled={!candidate.matches || pending}
        onClick={() => onSelect(candidate.employeeId)}
      >
        选用
      </Button>
    </li>
  );
}

/** 人员选择（FR-FCT-03）：按资格要求从资信库选真人，人员事实只来自选中的员工。 */
export function PersonSelectionSection({ projectId }: { projectId: string }) {
  const client = useQueryClient();
  const selection = useQuery(personSelectionOptions(projectId));
  const sheet = useQuery(factSheetOptions(projectId));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [choosing, setChoosing] = useState<PersonRequirement | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PersonRequirement | null>(
    null,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const requirements = selection.data?.requirements ?? [];
  const candidateQueries = useQueries({
    queries: requirements.map((row) =>
      personCandidatesOptions(projectId, row.id),
    ),
  });

  /** 人员事实变化会影响引用它的正文，一并刷新写作与导出状态。 */
  function refresh() {
    return Promise.all([
      client.invalidateQueries({ queryKey: ["workbench", projectId] }),
      client.invalidateQueries({ queryKey: ["sectionDraft", projectId] }),
      client.invalidateQueries({ queryKey: ["chapter", projectId] }),
      client.invalidateQueries({ queryKey: ["writingOverview", projectId] }),
      client.invalidateQueries({ queryKey: ["localDraftExport", projectId] }),
      client.invalidateQueries({ queryKey: ["projects"] }),
    ]);
  }

  const save = useMutation({
    mutationFn: (request: SavePersonRequirementRequest) =>
      window.projects.savePersonRequirement(projectId, request),
    onSuccess: (result) => {
      if (result.status === "saved") {
        setProblem(null);
        setDraft(null);
        void refresh();
        return;
      }
      setProblem(
        result.status === "not_found"
          ? "该人员要求已不存在，请重新读取。"
          : INVALID_MESSAGE[result.reason],
      );
    },
  });
  const remove = useMutation({
    mutationFn: (requirement: PersonRequirement) =>
      window.projects.deletePersonRequirement(projectId, {
        requirementId: requirement.id,
        expectedFactVersion: sheet.data?.version ?? 0,
      }),
    onSuccess: (result) => {
      setPendingDelete(null);
      if (result.status === "deleted") {
        setProblem(null);
        void refresh();
        return;
      }
      setProblem(
        result.status === "not_found"
          ? "该人员要求已不存在，请重新读取。"
          : "事实表已变化，请重新读取后再删除。",
      );
      void refresh();
    },
  });
  const select = useMutation({
    mutationFn: ({
      requirementId,
      employeeId,
    }: {
      requirementId: string;
      employeeId: string;
    }) =>
      window.projects.selectPerson(projectId, {
        requirementId,
        employeeId,
        expectedFactVersion: sheet.data?.version ?? 0,
      }),
    onSuccess: (result) => {
      if (result.status === "selected") {
        setProblem(null);
        setChoosing(null);
        void refresh();
        return;
      }
      if (result.status === "mismatch") {
        setProblem(`该员工不满足资格要求：${result.gaps.join("；")}`);
      } else if (result.status === "label_taken") {
        setProblem(
          `事实表里已有名为「${result.label}」的人工条目，请先处理它再选用。`,
        );
      } else if (result.status === "not_found") {
        setProblem("人员要求或资信库员工已不存在，请重新读取。");
      } else {
        setProblem("事实表已变化，请重新读取后再选用。");
      }
      void refresh();
    },
  });
  const clear = useMutation({
    mutationFn: (requirement: PersonRequirement) =>
      window.projects.clearPersonSelection(projectId, {
        requirementId: requirement.id,
        expectedFactVersion: sheet.data?.version ?? 0,
      }),
    onSuccess: (result) => {
      if (result.status === "cleared") {
        setProblem(null);
        void refresh();
        return;
      }
      setProblem(
        result.status === "not_found"
          ? "该人员要求已不存在，请重新读取。"
          : "事实表已变化，请重新读取后再清除。",
      );
      void refresh();
    },
  });

  const candidatesReady =
    candidateQueries.length === requirements.length &&
    candidateQueries.every((query) => query.isSuccess);
  const assignments = candidatesReady
    ? suggestPersonAssignments(
        requirements,
        Object.fromEntries(
          requirements.map((row, index) => [
            row.id,
            candidateQueries[index].data ?? [],
          ]),
        ),
      )
    : [];
  const assignmentById = new Map(
    assignments.map((row) => [row.requirementId, row]),
  );
  const choosingIndex = choosing
    ? requirements.findIndex((row) => row.id === choosing.id)
    : -1;
  const candidates =
    choosingIndex >= 0 ? candidateQueries[choosingIndex] : undefined;
  const choosingAssignment = choosing
    ? (assignmentById.get(choosing.id) ?? null)
    : null;
  const ai = useQuery(factDraftOptions(projectId)).data;
  const suggestions =
    ai?.findings === "current"
      ? (ai.draft?.groups
          .flatMap((group) => group.items)
          .filter(
            (item) =>
              item.category === "person" &&
              !requirements.some((row) => row.role === item.label),
          )
          .map(personSuggestion) ?? [])
      : [];
  const pending = requirements.filter(
    (requirement) => requirement.status !== "selected",
  );

  return (
    <Section
      title="人员选择"
      description="按资格要求从资信库选真人；推荐仅供核对，需逐项采纳后才写入人员事实。"
      actions={
        <Button icon={Plus} onClick={() => setDraft(emptyDraft())}>
          新增要求
        </Button>
      }
    >
      {selection.isError ? (
        <p role="alert">无法读取人员要求，请重试。</p>
      ) : selection.isPending ? (
        <p role="status">正在读取人员要求…</p>
      ) : (
        <div className="space-y-3">
          {suggestions.map((suggestion, index) => (
            <div
              key={index}
              className="flex items-center gap-3 rounded-md border border-line p-3"
            >
              <div className="flex-1 text-sm">
                <strong>AI 提取 · {suggestion.role}</strong>
                <p>{suggestion.note}</p>
              </div>
              <Button size="sm" onClick={() => setDraft(suggestion)}>
                核对岗位要求
              </Button>
            </div>
          ))}
          {suggestions.length === 0 &&
            requirements.length === 0 &&
            ai?.basis === "outline_required" && (
              <p className="text-sm text-fg-muted">
                确认一级目录并起草事实后，可从候选岗位生成人员要求。
              </p>
            )}
          {suggestions.length === 0 &&
            requirements.length === 0 &&
            ai?.basis === "stale" && (
              <p className="text-sm text-fg-muted">
                确认招标解析并起草事实后，可从候选岗位生成人员要求。
              </p>
            )}
          {assignments
            .filter((row) => !row.kept)
            .map((row) => {
              const requirement = requirements.find(
                (item) => item.id === row.requirementId,
              );
              if (!requirement) return null;
              return (
                <div
                  key={row.requirementId}
                  className="flex items-start gap-3 rounded-md border border-line p-3"
                >
                  <div className="min-w-0 flex-1 space-y-1 text-sm">
                    <strong>人员推荐 · {requirement.role}</strong>
                    {row.candidate ? (
                      <>
                        <p>
                          建议 {row.candidate.name}
                          {row.candidate.matches
                            ? ""
                            : "（未满足全部已录入条件）"}
                        </p>
                        <p className="text-xs text-fg-muted">
                          依据：{row.reasons.join("；")}
                        </p>
                        {row.gaps.length > 0 && (
                          <p className="text-xs text-failed-fg">
                            缺口：{row.gaps.join("；")}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-fg-muted">
                        {row.reasons.join("；")}
                      </p>
                    )}
                  </div>
                  {row.candidate?.matches ? (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={select.isPending}
                      onClick={() => {
                        const candidate = row.candidate;
                        if (!candidate) return;
                        select.mutate({
                          requirementId: requirement.id,
                          employeeId: candidate.employeeId,
                        });
                      }}
                    >
                      采纳推荐
                    </Button>
                  ) : null}
                </div>
              );
            })}
          {pending.length > 0 && (
            <Notice
              tone="stale"
              icon={TriangleAlert}
              title={`${pending.length} 个角色尚未选定合格人员`}
            >
              未选定、员工已删除或不再符合要求的角色会进入待办，写作不引用它们的人员事实。
            </Notice>
          )}
          {problem && (
            <p role="alert" className="text-sm text-failed-fg">
              {problem}
            </p>
          )}
          <DataTable
            rows={requirements}
            rowKey={(row) => row.id}
            empty="还没有人员要求"
            columns={[
              {
                key: "role",
                header: "角色",
                width: "w-32",
                render: (row) => (
                  <span className="font-medium text-fg">{row.role}</span>
                ),
              },
              {
                key: "qualification",
                header: "资格要求",
                render: (row) => (
                  <span className="text-fg-muted">
                    {qualificationText(row)}
                  </span>
                ),
              },
              {
                key: "employee",
                header: "选定人员",
                width: "w-32",
                render: (row) =>
                  row.employeeName ? (
                    <span className="text-fg">{row.employeeName}</span>
                  ) : (
                    <span className="text-fg-subtle">—</span>
                  ),
              },
              {
                key: "status",
                header: "状态",
                width: "w-36",
                render: (row) => (
                  <span className="flex flex-wrap gap-1">
                    <Badge tone={STATUS_META[row.status].tone}>
                      {STATUS_META[row.status].label}
                    </Badge>
                  </span>
                ),
              },
              {
                key: "actions",
                header: "操作",
                width: "w-56",
                align: "right",
                render: (row) => (
                  <span className="flex justify-end gap-1.5">
                    <Button
                      size="sm"
                      icon={UserCheck}
                      onClick={() => {
                        setProblem(null);
                        setChoosing(row);
                      }}
                    >
                      {row.employeeId ? "改选" : "选择人员"}
                    </Button>
                    {row.employeeId && (
                      <Button
                        size="sm"
                        disabled={clear.isPending}
                        onClick={() => clear.mutate(row)}
                      >
                        清除
                      </Button>
                    )}
                    <Button size="sm" onClick={() => setDraft(draftOf(row))}>
                      编辑
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setPendingDelete(row)}
                    >
                      删除
                    </Button>
                  </span>
                ),
              },
            ]}
          />
          {requirements.some((row) => row.gaps.length > 0) && (
            <ul className="space-y-1 text-xs text-failed-fg">
              {requirements
                .filter((row) => row.gaps.length > 0)
                .map((row) => (
                  <li key={row.id}>
                    {row.role}：{row.gaps.join("；")}
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}

      <Dialog
        open={draft !== null}
        onOpenChange={(open) => !open && setDraft(null)}
        title={draft?.id ? "编辑人员要求" : "新增人员要求"}
        description="资格要求用于筛选资信库员工；角色名在项目内唯一。"
        footer={
          <>
            <Button onClick={() => setDraft(null)}>取消</Button>
            <Button
              variant="primary"
              disabled={save.isPending}
              onClick={() => draft && save.mutate(toRequest(draft))}
            >
              保存
            </Button>
          </>
        }
      >
        {draft && (
          <div className="space-y-3">
            <Field label="角色">
              <Input
                value={draft.role}
                onChange={(event) => {
                  const role = event.currentTarget.value;
                  setDraft({ ...draft, role });
                }}
              />
            </Field>
            <Field label="证书" hint="多项用逗号分隔；选中的员工须全部具备。">
              <Input
                value={draft.certificates}
                onChange={(event) => {
                  const certificates = event.currentTarget.value;
                  setDraft({ ...draft, certificates });
                }}
              />
            </Field>
            <Field label="职称关键字" hint="员工职称须包含该关键字。">
              <Input
                value={draft.titleKeyword}
                onChange={(event) => {
                  const titleKeyword = event.currentTarget.value;
                  setDraft({ ...draft, titleKeyword });
                }}
              />
            </Field>
            <Field label="最低工作年限">
              <Input
                type="number"
                min={0}
                value={draft.minYears}
                onChange={(event) => {
                  const minYears = event.currentTarget.value;
                  setDraft({ ...draft, minYears });
                }}
              />
            </Field>
            <Field label="备注">
              <textarea
                className={TEXTAREA}
                rows={2}
                value={draft.note}
                onChange={(event) => {
                  const note = event.currentTarget.value;
                  setDraft({ ...draft, note });
                }}
              />
            </Field>
          </div>
        )}
      </Dialog>

      <Dialog
        open={choosing !== null}
        onOpenChange={(open) => !open && setChoosing(null)}
        title={choosing ? `选择人员 · ${choosing.role}` : "选择人员"}
        description="只列出资信库员工；不符合资格要求的不能选用。"
      >
        {choosing && (
          <div className="space-y-3">
            <p className="text-xs text-fg-muted">
              资格要求：{qualificationText(choosing)}
            </p>
            {candidates?.isError ? (
              <p role="alert">无法读取资信库员工，请重试。</p>
            ) : !candidates || candidates.isPending ? (
              <p role="status">正在读取资信库员工…</p>
            ) : (candidates.data ?? []).length === 0 ? (
              <p className="text-sm text-fg-muted">
                资信库还没有员工，请先到资料库维护。
              </p>
            ) : (
              <ul className="rounded-md border border-line">
                <li role="presentation" className="bg-subtle p-2 text-sm">
                  {assignmentBanner(
                    choosingAssignment,
                    candidatesReady,
                    candidates.data?.[0],
                  )}
                  {choosingAssignment && choosingAssignment.gaps.length > 0 && (
                    <p className="mt-1 text-xs text-failed-fg">
                      缺口：{choosingAssignment.gaps.join("；")}
                    </p>
                  )}
                </li>
                {(candidates.data ?? []).map((candidate) => (
                  <CandidateRow
                    key={candidate.employeeId}
                    candidate={candidate}
                    pending={select.isPending}
                    recommended={
                      choosingAssignment?.candidate?.employeeId ===
                      candidate.employeeId
                    }
                    onSelect={(employeeId) =>
                      select.mutate({
                        requirementId: choosing.id,
                        employeeId,
                      })
                    }
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </Dialog>

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title="删除人员要求"
        description="删除要求会一并移除它写入的人员事实；资信库员工不受影响。"
        footer={
          <>
            <Button onClick={() => setPendingDelete(null)}>取消</Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => pendingDelete && remove.mutate(pendingDelete)}
            >
              删除
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg">
          确认删除「{pendingDelete?.role}」的人员要求？
        </p>
      </Dialog>
    </Section>
  );
}
