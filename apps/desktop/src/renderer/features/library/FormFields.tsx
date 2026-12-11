import { Input } from "../../components/Input";

const TEXTAREA =
  "w-full rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-base text-fg " +
  "focus:border-accent focus:ring-2 focus:ring-accent-ring focus:outline-none";

/** 带标签的输入框：标签按 `id` 关联控件，界面与测试都按标签定位。 */
export function LabeledInput({
  id,
  label,
  type = "text",
  value,
  onChange,
}: {
  id: string;
  label: string;
  type?: "text" | "date" | "month" | "number";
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
        type={type}
        min={type === "number" ? 0 : undefined}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </div>
  );
}

/** 带标签的多行输入框；取值在事件回调里同步取出，不在状态更新里读事件对象。 */
export function LabeledTextarea({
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
      <textarea
        id={id}
        rows={2}
        className={TEXTAREA}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </div>
  );
}
