import { CircleCheck, CircleX, PlugZap } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { cn } from "../../lib/cn";
import { formatDateTime, formatDuration, formatNumber } from "../../lib/format";
import type {
  ConnectionTest,
  ImageModelProfile,
  ModelProfile,
  TextModelProfile,
} from "../../queries/settings";
import { notYet, SIZE_LABEL } from "../shared/labels";
import { Mono } from "./SettingRow";

const UNAVAILABLE = notYet("M1-09-09");

export function TextModelList({ rows }: { rows: TextModelProfile[] }) {
  return (
    <ProfileList>
      {rows.map((profile) => (
        <ProfileCard key={profile.id} profile={profile}>
          <Item label="上下文上限">
            {formatNumber(profile.contextLimit)} tokens
          </Item>
          <Item label="结构化输出">
            {profile.structuredOutput ? "支持" : "不支持，改用文本解析"}
          </Item>
        </ProfileCard>
      ))}
    </ProfileList>
  );
}

export function ImageModelList({ rows }: { rows: ImageModelProfile[] }) {
  return (
    <ProfileList>
      {rows.map((profile) => (
        <ProfileCard key={profile.id} profile={profile}>
          <Item label="默认比例">{SIZE_LABEL[profile.defaultSize]}</Item>
        </ProfileCard>
      ))}
    </ProfileList>
  );
}

function ProfileList({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-line">{children}</div>;
}

function ProfileCard({
  profile,
  children,
}: {
  profile: ModelProfile;
  children: ReactNode;
}) {
  return (
    <article className="px-4 py-3">
      <header className="flex items-center gap-2">
        <h4 className="text-sm font-semibold text-fg">{profile.name}</h4>
        {profile.active && <Badge tone="accent">当前使用</Badge>}
        <div className="ml-auto flex items-center gap-2">
          {!profile.active && (
            <Button size="sm" unavailable={UNAVAILABLE}>
              设为当前
            </Button>
          )}
          <Button size="sm" unavailable={UNAVAILABLE}>
            编辑
          </Button>
          <Button size="sm" icon={PlugZap} unavailable={UNAVAILABLE}>
            测试连接
          </Button>
        </div>
      </header>
      <dl className="mt-2.5 grid grid-cols-[auto_1fr_auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <Item label="Base URL">
          <Mono>{profile.baseUrl}</Mono>
        </Item>
        <Item label="模型名">
          <Mono>{profile.model}</Mono>
        </Item>
        <Item label="API Key">
          {profile.apiKeyMasked ? (
            <Mono>{profile.apiKeyMasked}</Mono>
          ) : (
            <span className="text-fg-subtle">未填写</span>
          )}
        </Item>
        {children}
      </dl>
      {profile.lastTest && <TestResult test={profile.lastTest} />}
    </article>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-fg-subtle">{label}</dt>
      <dd className="min-w-0 text-fg">{children}</dd>
    </>
  );
}

function TestResult({ test }: { test: ConnectionTest }) {
  const Icon = test.ok ? CircleCheck : CircleX;
  return (
    <p
      className={cn(
        "mt-2.5 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs",
        test.ok ? "bg-done-soft text-done-fg" : "bg-failed-soft text-failed-fg",
      )}
    >
      <Icon className="size-3.5 shrink-0" strokeWidth={2} />
      <span className="font-medium">{test.ok ? "连接正常" : "连接失败"}</span>
      <span className="min-w-0 flex-1 truncate">{test.summary}</span>
      <span className="shrink-0 tabular-nums opacity-80">
        {formatDuration(test.durationMs)} · {formatDateTime(test.at)}
      </span>
    </p>
  );
}
