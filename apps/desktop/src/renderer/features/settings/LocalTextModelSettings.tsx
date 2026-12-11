import type {
  TextModelPreferences,
  TextModelSettings,
  TextModelTestResult,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "../../components/Button";
import { Field, Input } from "../../components/Input";

const queryKey = ["text-model-settings"];
const defaults: TextModelPreferences = {
  baseUrl: "",
  model: "",
  timeoutMs: 60_000,
  jsonMode: true,
};
const saveErrors = {
  invalid: "核对地址、模型、超时和 API Key 后再保存。",
  changed: "配置已变化。请重新读取后再编辑。",
  unreadable: "本机配置无法读取，请检查配置文件及备份。",
  write_failed: "保存失败，请检查本机配置目录的访问权限。",
};
const testErrors: Record<
  Extract<TextModelTestResult, { status: "failed" }>["reason"],
  string
> = {
  invalid_configuration: "当前模型配置无效。",
  cancelled: "连接测试已取消。",
  timeout: "模型响应超时。",
  network: "无法连接模型网关，请检查地址和网络。",
  http: "模型网关拒绝了请求。",
  response_limit: "模型响应超过大小上限。",
  invalid_response: "模型返回的格式与当前设置不符。",
  incomplete: "模型未完整返回测试结果。",
};

function testMessage(result: TextModelTestResult): string {
  if (result.status === "ready")
    return `连接正常（${result.elapsedMs} 毫秒）。`;
  if (result.status !== "failed") return "请重新读取已保存的模型配置。";
  const status = result.httpStatus ? ` HTTP ${result.httpStatus}。` : "";
  return testErrors[result.reason] + status;
}

export function LocalTextModelSettings() {
  const settings = useQuery({
    queryKey,
    queryFn: () => window.settings.readTextModel(),
  });
  if (settings.isPending)
    return <p className="px-4 py-3 text-sm text-fg-muted">正在读取模型配置…</p>;
  if (settings.isError || settings.data.status === "unreadable")
    return (
      <p role="alert" className="px-4 py-3 text-sm text-failed-fg">
        无法读取模型配置，请检查本机配置文件及备份。
      </p>
    );
  return (
    <TextModelForm key={settings.data.revision} settings={settings.data} />
  );
}

function TextModelForm({
  settings,
}: {
  settings: Exclude<TextModelSettings, { status: "unreadable" }>;
}) {
  const client = useQueryClient();
  const original = settings.status === "ready" ? settings.model : defaults;
  const [model, setModel] = useState(original);
  const [apiKey, setApiKey] = useState("");
  const save = useMutation({
    mutationFn: () =>
      window.settings.saveTextModel({
        expectedRevision: settings.revision,
        model,
        apiKey: apiKey || undefined,
      }),
    onSuccess(result) {
      if (result.status !== "saved") return;
      setApiKey("");
      client.setQueryData(queryKey, result.settings);
    },
  });
  const test = useMutation({
    mutationFn: () => window.settings.testTextModel(settings.revision),
  });
  const pending = save.isPending || test.isPending;
  const changed =
    Boolean(apiKey) ||
    model.baseUrl !== original.baseUrl ||
    model.model !== original.model ||
    model.timeoutMs !== original.timeoutMs ||
    model.jsonMode !== original.jsonMode;
  const recovered = settings.status === "ready" && settings.recovered;
  const saveProblem =
    save.data && save.data.status !== "saved"
      ? saveErrors[save.data.status]
      : "";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    test.reset();
    save.mutate();
  }

  return (
    <form onSubmit={submit} className="space-y-4 px-4 py-4">
      {recovered && (
        <p role="status" className="text-sm text-stale-fg">
          正在使用上一份有效备份。保存可恢复主配置。
        </p>
      )}
      <fieldset disabled={pending} className="grid gap-4 md:grid-cols-2">
        <Field
          label="Base URL"
          hint="填写服务的完整版本路径，如 https://example.com/v1。"
        >
          <Input
            required
            type="url"
            value={model.baseUrl}
            onChange={(event) =>
              setModel({ ...model, baseUrl: event.target.value })
            }
          />
        </Field>
        <Field label="模型名">
          <Input
            required
            value={model.model}
            onChange={(event) =>
              setModel({ ...model, model: event.target.value })
            }
          />
        </Field>
        <Field
          label="API Key"
          hint={
            settings.status === "ready"
              ? "已保存。留空时保留现有密钥。"
              : undefined
          }
        >
          <Input
            type="password"
            required={settings.status === "empty"}
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
          />
        </Field>
        <Field label="请求超时（秒）">
          <Input
            required
            type="number"
            min={1}
            max={300}
            value={model.timeoutMs ? model.timeoutMs / 1000 : ""}
            onChange={(event) =>
              setModel({
                ...model,
                timeoutMs: Number(event.target.value) * 1000,
              })
            }
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={model.jsonMode}
            onChange={(event) =>
              setModel({ ...model, jsonMode: event.target.checked })
            }
          />
          启用 JSON 对象模式
        </label>
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          disabled={pending || (!changed && !recovered)}
        >
          {save.isPending ? "正在保存…" : "保存配置"}
        </Button>
        <Button
          disabled={pending || changed || settings.status === "empty"}
          onClick={() => test.mutate()}
        >
          {test.isPending ? "正在测试…" : "测试连接"}
        </Button>
        {save.data?.status === "changed" && (
          <Button onClick={() => void client.invalidateQueries({ queryKey })}>
            重新读取
          </Button>
        )}
      </div>
      {(saveProblem || save.isError || test.isError) && (
        <p role="alert" className="text-sm text-failed-fg">
          {saveProblem || "读取模型设置失败，请稍后重试。"}
        </p>
      )}
      {test.data && !changed && (
        <p role="status" className="text-sm text-fg-muted">
          {testMessage(test.data)}
        </p>
      )}
    </form>
  );
}
