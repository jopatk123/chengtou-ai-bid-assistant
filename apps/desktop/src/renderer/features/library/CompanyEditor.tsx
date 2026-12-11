import type {
  LibraryCompanyProfile,
  SaveLibraryProfileRequest,
  SaveLibraryProfileResult,
} from "@chengtou/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Input } from "../../components/Input";

const SENSITIVE_FIELDS = [
  { key: "creditCode", label: "统一社会信用代码" },
  { key: "phone", label: "联系电话" },
  { key: "email", label: "电子邮箱" },
  { key: "bank", label: "开户银行" },
  { key: "bankAccount", label: "银行账号" },
] as const;

type SensitiveKey = (typeof SENSITIVE_FIELDS)[number]["key"];
type SensitiveDraft = { value: string; clear: boolean };

type Draft = {
  name: string;
  legalRepresentative: string;
  address: string;
  contactPerson: string;
  sensitive: Record<SensitiveKey, SensitiveDraft>;
};

const INVALID_MESSAGE: Record<
  Extract<SaveLibraryProfileResult, { status: "invalid" }>["reason"],
  string
> = {
  malformed: "保存请求无效，请重试。",
  name_required: "请填写企业名称。",
  field_too_long: "填写内容超出长度限制。",
  empty_sensitive: "敏感字段请填写内容，或选择清除。",
};

function initialDraft(company: LibraryCompanyProfile | null): Draft {
  return {
    name: company?.name ?? "",
    legalRepresentative: company?.legalRepresentative ?? "",
    address: company?.address ?? "",
    contactPerson: company?.contactPerson ?? "",
    sensitive: {
      creditCode: { value: "", clear: false },
      phone: { value: "", clear: false },
      email: { value: "", clear: false },
      bank: { value: "", clear: false },
      bankAccount: { value: "", clear: false },
    },
  };
}

/** 敏感字段：清除的传 `null`，填了值的替换，其余省略以保留原值。 */
function toRequest(draft: Draft): SaveLibraryProfileRequest {
  const request: SaveLibraryProfileRequest = {
    name: draft.name,
    legalRepresentative: draft.legalRepresentative || null,
    address: draft.address || null,
    contactPerson: draft.contactPerson || null,
  };
  for (const { key } of SENSITIVE_FIELDS) {
    const field = draft.sensitive[key];
    if (field.clear) request[key] = null;
    else if (field.value.trim()) request[key] = field.value;
  }
  return request;
}

function PlainField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-fg">
        {label}
      </label>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </div>
  );
}

function CompanyForm({
  company,
  onClose,
}: {
  company: LibraryCompanyProfile | null;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => initialDraft(company));
  const save = useMutation({
    mutationFn: (request: SaveLibraryProfileRequest) =>
      window.library.saveProfile(request),
    onSuccess(result) {
      if (result.status !== "saved") return;
      void client.invalidateQueries({ queryKey: ["library"] });
      onClose();
    },
  });
  const problem = save.isError
    ? "暂时无法保存企业信息，请重试。"
    : save.data?.status === "invalid"
      ? INVALID_MESSAGE[save.data.reason]
      : undefined;

  function setSensitive(key: SensitiveKey, next: SensitiveDraft) {
    setDraft((current) => ({
      ...current,
      sensitive: { ...current.sensitive, [key]: next },
    }));
  }

  return (
    <div className="space-y-4">
      <PlainField
        id="company-name"
        label="企业名称"
        value={draft.name}
        onChange={(name) => setDraft((current) => ({ ...current, name }))}
      />
      <PlainField
        id="company-legal-representative"
        label="法定代表人"
        value={draft.legalRepresentative}
        onChange={(legalRepresentative) =>
          setDraft((current) => ({ ...current, legalRepresentative }))
        }
      />
      <PlainField
        id="company-address"
        label="注册地址"
        value={draft.address}
        onChange={(address) => setDraft((current) => ({ ...current, address }))}
      />
      <PlainField
        id="company-contact-person"
        label="联系人"
        value={draft.contactPerson}
        onChange={(contactPerson) =>
          setDraft((current) => ({ ...current, contactPerson }))
        }
      />
      <div className="space-y-3 border-t border-line pt-3">
        <p className="text-xs text-fg-subtle">
          敏感字段只用于商务回填，保存后界面只显示脱敏值；留空表示不修改。
        </p>
        {SENSITIVE_FIELDS.map(({ key, label }) => {
          const field = draft.sensitive[key];
          const current = company?.[key];
          return (
            <div
              key={key}
              role="group"
              aria-labelledby={`company-${key}-label`}
              className="space-y-1.5"
            >
              <label
                id={`company-${key}-label`}
                htmlFor={`company-${key}`}
                className="block text-sm font-medium text-fg"
              >
                {label}
              </label>
              <div className="flex gap-2">
                <Input
                  id={`company-${key}`}
                  value={field.clear ? "" : field.value}
                  disabled={field.clear}
                  placeholder={
                    field.clear
                      ? "保存后清除"
                      : current
                        ? `当前 ${current.masked}，留空不修改`
                        : "未填写"
                  }
                  onChange={(event) =>
                    setSensitive(key, {
                      ...field,
                      value: event.currentTarget.value,
                    })
                  }
                />
                <Button
                  size="sm"
                  aria-pressed={field.clear}
                  onClick={() =>
                    setSensitive(key, { value: "", clear: !field.clear })
                  }
                >
                  {field.clear ? "撤销清除" : "清除"}
                </Button>
              </div>
            </div>
          );
        })}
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
          onClick={() => save.mutate(toRequest(draft))}
        >
          保存
        </Button>
      </div>
    </div>
  );
}

/** 企业基本信息编辑（FR-LIB-01）；打开时按当前信息重置草稿。 */
export function CompanyEditor({
  open,
  company,
  onOpenChange,
}: {
  open: boolean;
  company: LibraryCompanyProfile | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="企业基本信息"
      description="跨项目共用，只保存在本机资料库；项目只记录引用。"
    >
      {open && (
        <CompanyForm company={company} onClose={() => onOpenChange(false)} />
      )}
    </Dialog>
  );
}
