import type {
  LibraryAsset,
  LibraryEmployee,
  SaveLibraryEmployeeRequest,
  SaveLibraryEmployeeResult,
} from "@chengtou/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { DataTable } from "../../components/DataTable";
import { Dialog } from "../../components/Dialog";
import { Notice } from "../../components/Notice";
import { isDemoMode } from "../../queries/dataSource";
import { LabeledInput, LabeledTextarea } from "./FormFields";
import { Sensitive } from "./Sensitive";
import {
  SensitiveField,
  sensitiveRequestValue,
  type SensitiveDraft,
} from "./SensitiveField";

const SENSITIVE_FIELDS = [
  { key: "idCardNo", label: "证件号" },
  { key: "phone", label: "联系电话" },
  { key: "email", label: "电子邮箱" },
] as const;

type SensitiveKey = (typeof SENSITIVE_FIELDS)[number]["key"];

const INVALID_MESSAGE: Record<
  Extract<SaveLibraryEmployeeResult, { status: "invalid" }>["reason"],
  string
> = {
  malformed: "保存请求无效，请重试。",
  name_required: "请填写姓名。",
  field_too_long: "填写内容超出长度限制。",
  empty_sensitive: "敏感字段请填写内容，或选择清除。",
  number_invalid: "工作年限需为不小于 0 的数字。",
  list_invalid: "证书数量或长度超出上限。",
  unknown_asset: "关联的照片已不存在，请重新选择。",
};

type Message = { tone: "info" | "failed" | "stale"; text: string };

type Draft = {
  name: string;
  role: string;
  title: string;
  education: string;
  major: string;
  yearsExperience: string;
  certificates: string;
  photoAssetId: string;
  bio: string;
  sensitive: Record<SensitiveKey, SensitiveDraft>;
};

function initialDraft(employee: LibraryEmployee | null): Draft {
  return {
    name: employee?.name ?? "",
    role: employee?.role ?? "",
    title: employee?.title ?? "",
    education: employee?.education ?? "",
    major: employee?.major ?? "",
    yearsExperience:
      employee?.yearsExperience === null ||
      employee?.yearsExperience === undefined
        ? ""
        : String(employee.yearsExperience),
    certificates: employee?.certificates.join("，") ?? "",
    photoAssetId: employee?.photoAssetId ?? "",
    bio: employee?.bio ?? "",
    sensitive: {
      idCardNo: { value: "", clear: false },
      phone: { value: "", clear: false },
      email: { value: "", clear: false },
    },
  };
}

function toRequest(
  draft: Draft,
  id: string | undefined,
): SaveLibraryEmployeeRequest {
  const request: SaveLibraryEmployeeRequest = {
    ...(id ? { id } : {}),
    name: draft.name,
    role: draft.role || null,
    title: draft.title || null,
    education: draft.education || null,
    major: draft.major || null,
    yearsExperience: draft.yearsExperience.trim()
      ? Number(draft.yearsExperience)
      : null,
    certificates: draft.certificates
      .split(/[,，]/)
      .map((item) => item.trim())
      .filter(Boolean),
    photoAssetId: draft.photoAssetId || null,
    bio: draft.bio || null,
  };
  for (const { key } of SENSITIVE_FIELDS) {
    const value = sensitiveRequestValue(draft.sensitive[key]);
    if (value !== undefined) request[key] = value;
  }
  return request;
}

function EmployeeForm({
  employee,
  assets,
  onClose,
}: {
  employee: LibraryEmployee | null;
  assets: LibraryAsset[];
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => initialDraft(employee));
  const save = useMutation({
    mutationFn: (request: SaveLibraryEmployeeRequest) =>
      window.library.saveEmployee(request),
    onSuccess(result) {
      if (result.status !== "saved") return;
      void client.invalidateQueries({ queryKey: ["library"] });
      onClose();
    },
  });
  const problem = save.isError
    ? "暂时无法保存员工信息，请重试。"
    : save.data?.status === "invalid"
      ? INVALID_MESSAGE[save.data.reason]
      : save.data?.status === "not_found"
        ? "员工已不存在，请关闭后重新新增。"
        : undefined;

  function setSensitive(key: SensitiveKey, next: SensitiveDraft) {
    setDraft((current) => ({
      ...current,
      sensitive: { ...current.sensitive, [key]: next },
    }));
  }

  return (
    <div className="space-y-4">
      <LabeledInput
        id="employee-name"
        label="姓名"
        value={draft.name}
        onChange={(name) => setDraft((current) => ({ ...current, name }))}
      />
      <LabeledInput
        id="employee-role"
        label="角色"
        value={draft.role}
        onChange={(role) => setDraft((current) => ({ ...current, role }))}
      />
      <LabeledInput
        id="employee-title"
        label="职称"
        value={draft.title}
        onChange={(title) => setDraft((current) => ({ ...current, title }))}
      />
      <div className="grid grid-cols-2 gap-3">
        <LabeledInput
          id="employee-education"
          label="学历"
          value={draft.education}
          onChange={(education) =>
            setDraft((current) => ({ ...current, education }))
          }
        />
        <LabeledInput
          id="employee-major"
          label="专业"
          value={draft.major}
          onChange={(major) => setDraft((current) => ({ ...current, major }))}
        />
      </div>
      <LabeledInput
        id="employee-years"
        label="工作年限"
        type="number"
        value={draft.yearsExperience}
        onChange={(yearsExperience) =>
          setDraft((current) => ({ ...current, yearsExperience }))
        }
      />
      <LabeledInput
        id="employee-certificates"
        label="证书"
        value={draft.certificates}
        onChange={(certificates) =>
          setDraft((current) => ({ ...current, certificates }))
        }
      />
      <div className="space-y-1.5">
        <label
          htmlFor="employee-photo"
          className="block text-sm font-medium text-fg"
        >
          照片
        </label>
        <select
          id="employee-photo"
          className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-base text-fg"
          value={draft.photoAssetId}
          onChange={(event) => {
            const photoAssetId = event.currentTarget.value;
            setDraft((current) => ({ ...current, photoAssetId }));
          }}
        >
          <option value="">不关联照片</option>
          {assets.map((asset) => (
            <option key={asset.id} value={asset.id}>
              {asset.name}
            </option>
          ))}
        </select>
      </div>
      <LabeledTextarea
        id="employee-bio"
        label="简介"
        value={draft.bio}
        onChange={(bio) => setDraft((current) => ({ ...current, bio }))}
      />
      <div className="space-y-3 border-t border-line pt-3">
        <p className="text-xs text-fg-subtle">
          敏感字段只用于商务回填，保存后界面只显示脱敏值；留空表示不修改。
        </p>
        {SENSITIVE_FIELDS.map(({ key, label }) => (
          <SensitiveField
            key={key}
            id={`employee-${key}`}
            label={label}
            current={employee?.[key] ?? null}
            draft={draft.sensitive[key]}
            onChange={(next) => setSensitive(key, next)}
          />
        ))}
      </div>
      {problem && (
        <p role="alert" className="text-sm text-failed-fg">
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-2 border-t border-line pt-3">
        <Button onClick={onClose}>取消</Button>
        <Button
          variant="primary"
          disabled={save.isPending}
          onClick={() => save.mutate(toRequest(draft, employee?.id))}
        >
          保存
        </Button>
      </div>
    </div>
  );
}

function EmployeeEditor({
  open,
  employee,
  assets,
  onOpenChange,
}: {
  open: boolean;
  employee: LibraryEmployee | null;
  assets: LibraryAsset[];
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={employee ? "编辑员工" : "新增员工"}
      description="员工信息保存在本机资料库，项目只记录引用；关联的照片不会被复制。"
    >
      {open && (
        <EmployeeForm
          employee={employee}
          assets={assets}
          onClose={() => onOpenChange(false)}
        />
      )}
    </Dialog>
  );
}

/** 员工（FR-LIB-03）：维护条目、证书与照片，按角色筛选，敏感字段只回显脱敏值。 */
export function EmployeePanel({
  rows,
  assets,
}: {
  rows: LibraryEmployee[];
  assets: LibraryAsset[];
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState<LibraryEmployee | null>(null);
  const [creating, setCreating] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<LibraryEmployee | null>(
    null,
  );
  const [message, setMessage] = useState<Message | null>(null);
  const [roleFilter, setRoleFilter] = useState("");
  const remove = useMutation({
    mutationFn: (employeeId: string) =>
      window.library.deleteEmployee(employeeId),
    onSuccess(result) {
      setPendingDelete(null);
      if (result.status === "deleted") {
        setMessage(null);
        void client.invalidateQueries({ queryKey: ["library"] });
      } else {
        setMessage({ tone: "failed", text: "员工已不存在。" });
      }
    },
  });

  const roles = [
    ...new Set(
      rows
        .map((row) => row.role)
        .filter((role): role is string => Boolean(role)),
    ),
  ].sort();
  const visible = roleFilter
    ? rows.filter((row) => row.role === roleFilter)
    : rows;

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        {roles.length > 0 ? (
          <div className="space-y-1.5">
            <label
              htmlFor="employee-role-filter"
              className="block text-sm font-medium text-fg"
            >
              角色筛选
            </label>
            <select
              id="employee-role-filter"
              className="h-8 w-48 rounded-md border border-line-strong bg-surface px-2.5 text-base text-fg"
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.currentTarget.value)}
            >
              <option value="">全部角色</option>
              {roles.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <span />
        )}
        {!isDemoMode && (
          <Button icon={Plus} onClick={() => setCreating(true)}>
            新增员工
          </Button>
        )}
      </div>
      {message && (
        <Notice tone={message.tone} icon={CircleAlert}>
          {message.text}
        </Notice>
      )}
      <DataTable
        rows={visible}
        rowKey={(row) => row.id}
        empty={rows.length === 0 ? "还没有员工" : "没有该角色的员工"}
        columns={[
          {
            key: "name",
            header: "姓名",
            width: "w-24",
            render: (row) => (
              <span className="font-medium text-fg">{row.name}</span>
            ),
          },
          {
            key: "role",
            header: "角色",
            width: "w-28",
            render: (row) =>
              row.role ? (
                <Badge tone="accent">{row.role}</Badge>
              ) : (
                <span className="text-fg-subtle">未填写</span>
              ),
          },
          {
            key: "profile",
            header: "职称 · 学历 · 专业",
            render: (row) => {
              const parts = [row.title, row.education, row.major].filter(
                (part): part is string => Boolean(part),
              );
              return parts.length ? (
                <span className="text-fg-muted">{parts.join(" · ")}</span>
              ) : (
                <span className="text-fg-subtle">未填写</span>
              );
            },
          },
          {
            key: "certs",
            header: "证书",
            width: "w-64",
            render: (row) =>
              row.certificates.length ? (
                <span className="flex gap-1 overflow-hidden">
                  {row.certificates.map((cert) => (
                    <Badge key={cert} outline>
                      {cert}
                    </Badge>
                  ))}
                </span>
              ) : (
                <span className="text-fg-subtle">未填写</span>
              ),
          },
          {
            key: "phone",
            header: "联系方式",
            width: "w-36",
            render: (row) => <Sensitive value={row.phone} />,
          },
          {
            key: "photo",
            header: "照片",
            width: "w-14",
            render: (row) =>
              row.photoAssetId ? (
                "有"
              ) : (
                <span className="text-stale-fg">缺</span>
              ),
          },
          ...(isDemoMode
            ? []
            : [
                {
                  key: "actions",
                  header: "操作",
                  width: "w-32",
                  align: "right" as const,
                  render: (row: LibraryEmployee) => (
                    <span className="flex justify-end gap-1.5">
                      <Button size="sm" onClick={() => setEditing(row)}>
                        编辑
                      </Button>
                      <Button
                        size="sm"
                        icon={Trash2}
                        onClick={() => setPendingDelete(row)}
                      >
                        删除
                      </Button>
                    </span>
                  ),
                },
              ]),
        ]}
      />
      {!isDemoMode && (
        <>
          <EmployeeEditor
            open={creating || editing !== null}
            employee={editing}
            assets={assets}
            onOpenChange={(open) => {
              if (open) return;
              setCreating(false);
              setEditing(null);
            }}
          />
          <Dialog
            open={pendingDelete !== null}
            onOpenChange={(open) => !open && setPendingDelete(null)}
            title="删除员工"
            description="员工从本机资料库移除，关联的照片保留。"
            footer={
              <>
                <Button onClick={() => setPendingDelete(null)}>取消</Button>
                <Button
                  variant="danger"
                  disabled={remove.isPending}
                  onClick={() =>
                    pendingDelete && remove.mutate(pendingDelete.id)
                  }
                >
                  删除
                </Button>
              </>
            }
          >
            <p className="text-sm text-fg">
              确认删除「{pendingDelete?.name}」？
            </p>
          </Dialog>
        </>
      )}
    </div>
  );
}
