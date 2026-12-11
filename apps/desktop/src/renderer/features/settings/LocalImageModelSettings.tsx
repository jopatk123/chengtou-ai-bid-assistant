import {
  FIGURE_IMAGE_PIXELS,
  FIGURE_SIZES,
  IMAGE_CONCURRENCY,
  type FigureSize,
  type ImageModelPreferences,
  type ImageModelSettings,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "../../components/Button";
import { Field, Input } from "../../components/Input";
import {
  imageModelSettingsKey,
  imageModelTestMessage,
} from "../../queries/imageModel";

const defaults: ImageModelPreferences = {
  baseUrl: "",
  model: "",
  defaultSize: "wide",
  timeoutMs: 90_000,
  concurrency: IMAGE_CONCURRENCY.default,
};
const saveErrors = {
  key_required: "服务地址已切换，请输入该服务的 API Key 再保存。",
  invalid: "核对地址、模型、比例、超时、并发和 API Key 后再保存。",
  changed: "配置已变化。请重新读取后再编辑。",
  unreadable: "本机配置无法读取，请检查配置文件及备份。",
  write_failed: "保存失败，请检查本机配置目录的访问权限。",
};
const sizeLabels: Record<FigureSize, string> = {
  square: "方形",
  wide: "宽幅",
  tall: "竖幅",
  panorama: "全景",
};
const concurrencyOptions = Array.from(
  { length: IMAGE_CONCURRENCY.max - IMAGE_CONCURRENCY.min + 1 },
  (_, index) => IMAGE_CONCURRENCY.min + index,
);

export function LocalImageModelSettings() {
  const settings = useQuery({
    queryKey: imageModelSettingsKey,
    queryFn: () => window.settings.readImageModel(),
    refetchOnMount: "always",
  });
  if (settings.isPending)
    return (
      <p className="px-4 py-3 text-sm text-fg-muted">正在读取图像模型配置…</p>
    );
  if (settings.isError || settings.data.status === "unreadable")
    return (
      <p role="alert" className="px-4 py-3 text-sm text-failed-fg">
        无法读取图像模型配置，请检查本机配置文件及备份。
      </p>
    );
  return (
    <ImageModelForm key={settings.data.revision} settings={settings.data} />
  );
}

function ImageModelForm({
  settings,
}: {
  settings: Exclude<ImageModelSettings, { status: "unreadable" }>;
}) {
  const client = useQueryClient();
  const original = settings.status === "ready" ? settings.model : defaults;
  const [model, setModel] = useState(original);
  const [apiKey, setApiKey] = useState("");
  const save = useMutation({
    mutationFn: () =>
      window.settings.saveImageModel({
        expectedRevision: settings.revision,
        model,
        apiKey: apiKey || undefined,
      }),
    onSuccess(result) {
      if (result.status !== "saved") return;
      setApiKey("");
      client.setQueryData(imageModelSettingsKey, result.settings);
    },
  });
  const test = useMutation({
    mutationFn: () => window.settings.testImageModel(settings.revision),
  });
  const pending = save.isPending || test.isPending;
  const changed =
    Boolean(apiKey) ||
    model.baseUrl !== original.baseUrl ||
    model.model !== original.model ||
    model.defaultSize !== original.defaultSize ||
    model.timeoutMs !== original.timeoutMs ||
    model.concurrency !== original.concurrency;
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
              ? "同一服务可留空沿用密钥。更换协议、主机或端口时须重新填写。"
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
        <Field label="默认比例" hint="配图未指定比例时按它请求图像模型。">
          <select
            className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-base text-fg focus:border-accent focus:ring-2 focus:ring-accent-ring focus:outline-none disabled:bg-subtle disabled:text-fg-subtle"
            value={model.defaultSize}
            onChange={(event) =>
              setModel({
                ...model,
                defaultSize: event.target.value as FigureSize,
              })
            }
          >
            {FIGURE_SIZES.map((size) => (
              <option key={size} value={size}>
                {sizeLabels[size]}（
                {FIGURE_IMAGE_PIXELS[size].replace("x", "×")}）
              </option>
            ))}
          </select>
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
        <Field label="并发" hint="同时进行的生图请求数，超出的请求排队。">
          <select
            className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-base text-fg focus:border-accent focus:ring-2 focus:ring-accent-ring focus:outline-none disabled:bg-subtle disabled:text-fg-subtle"
            value={model.concurrency}
            onChange={(event) =>
              setModel({ ...model, concurrency: Number(event.target.value) })
            }
          >
            {concurrencyOptions.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </Field>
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
          {test.isPending ? "正在测试…" : "测试生图"}
        </Button>
        {save.data?.status === "changed" && (
          <Button
            onClick={() =>
              void client.invalidateQueries({ queryKey: imageModelSettingsKey })
            }
          >
            重新读取
          </Button>
        )}
      </div>
      {(saveProblem || save.isError || test.isError) && (
        <p role="alert" className="text-sm text-failed-fg">
          {saveProblem || "读取图像模型设置失败，请稍后重试。"}
        </p>
      )}
      {test.data && !changed && (
        <p role="status" className="text-sm text-fg-muted">
          {imageModelTestMessage(test.data)}
        </p>
      )}
    </form>
  );
}
