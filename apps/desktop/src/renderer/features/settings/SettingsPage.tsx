import { Plus } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { Section } from "../../components/Panel";
import { Segmented } from "../../components/Tabs";
import { cn } from "../../lib/cn";
import { type AppSettings, useSettings } from "../../queries/settings";
import { useAppearance } from "../../stores/appearance";
import { notYet } from "../shared/labels";
import { PageHeader } from "../shared/PageHeader";
import { THEME_OPTIONS } from "../shared/themeOptions";
import {
  ConfigFileRows,
  DefaultsRows,
  LimitsRows,
  ParsingRows,
} from "./GeneralSettings";
import { LocalImageModelSettings } from "./LocalImageModelSettings";
import { LocalTextModelSettings } from "./LocalTextModelSettings";
import { ImageModelList, TextModelList } from "./ModelProfiles";
import { SettingRow } from "./SettingRow";

type SettingsSection = {
  id: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  body: ReactNode;
};

const EDIT = notYet("M1-09-09");

function configSections(settings: AppSettings): SettingsSection[] {
  const edit = (
    <Button size="sm" unavailable={EDIT}>
      编辑
    </Button>
  );
  const addProfile = (
    <Button size="sm" icon={Plus} unavailable={EDIT}>
      新增档案
    </Button>
  );
  return [
    {
      id: "text-model",
      title: "文本模型",
      description: "招标分析、目录、写作与复核使用；可保存多个档案并切换",
      actions: addProfile,
      body: <TextModelList rows={settings.textModels} />,
    },
    {
      id: "image-model",
      title: "图像模型",
      description: "AI 配图使用；测试会实际生成一张图并消耗额度",
      actions: addProfile,
      body: <ImageModelList rows={settings.imageModels} />,
    },
    {
      id: "limits",
      title: "并发、超时与重试",
      description: "文本与图像分别限流，越界值保存时校验",
      actions: edit,
      body: <LimitsRows limits={settings.limits} />,
    },
    {
      id: "parsing",
      title: "文件解析",
      actions: edit,
      body: <ParsingRows parsing={settings.parsing} />,
    },
    {
      id: "defaults",
      title: "生成默认值",
      description: "新建项目时带入，项目内可单独覆盖",
      actions: edit,
      body: <DefaultsRows defaults={settings.defaults} />,
    },
    {
      id: "config-file",
      title: "配置文件",
      actions: (
        <Button size="sm" unavailable={notYet("M1-00-05")}>
          打开所在文件夹
        </Button>
      ),
      body: <ConfigFileRows file={settings.configFile} />,
    },
  ];
}

const LOCAL_TEXT_MODEL: SettingsSection = {
  id: "text-model",
  title: "文本模型",
  description: "保存后可用固定短句测试连接。",
  body: <LocalTextModelSettings />,
};

const LOCAL_IMAGE_MODEL: SettingsSection = {
  id: "image-model",
  title: "图像模型",
  description: "AI 配图使用；测试会实际生成一张图并消耗额度。",
  body: <LocalImageModelSettings />,
};

const APPEARANCE: SettingsSection = {
  id: "appearance",
  title: "外观",
  body: <AppearanceRows />,
};

export function SettingsPage() {
  const { data: settings, isPending } = useSettings();
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="设置"
        description="本机配置，对所有项目生效；项目复制时不携带密钥。"
      />
      {!isPending && <SettingsBody settings={settings ?? null} />}
    </div>
  );
}

function SettingsBody({ settings }: { settings: AppSettings | null }) {
  const sections = settings
    ? [...configSections(settings), APPEARANCE]
    : [LOCAL_TEXT_MODEL, LOCAL_IMAGE_MODEL, APPEARANCE];
  const scroller = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(sections[0].id);

  const jumpTo = (id: string) => {
    setCurrent(id);
    document
      .getElementById(`settings-${id}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  /** 滚动时高亮视口顶部所在的分区；滚到底时高亮最后一节。 */
  const syncCurrent = () => {
    const root = scroller.current;
    if (!root) return;
    const atBottom =
      root.scrollTop + root.clientHeight >= root.scrollHeight - 4;
    let visible = sections[0].id;
    for (const section of sections) {
      const element = document.getElementById(`settings-${section.id}`);
      if (element && element.offsetTop <= root.scrollTop + 32)
        visible = section.id;
    }
    setCurrent(atBottom ? sections[sections.length - 1].id : visible);
  };

  return (
    <div className="flex min-h-0 flex-1">
      <nav
        aria-label="设置分区"
        className="w-48 shrink-0 space-y-0.5 border-r border-line bg-surface p-3"
      >
        {sections.map((section) => (
          <button
            key={section.id}
            type="button"
            onClick={() => jumpTo(section.id)}
            aria-current={current === section.id ? "true" : undefined}
            className={cn(
              "flex h-8 w-full items-center rounded-md px-2.5 text-left text-sm text-fg-muted hover:bg-muted hover:text-fg",
              current === section.id &&
                "bg-accent-soft font-medium text-accent-text hover:bg-accent-soft hover:text-accent-text",
            )}
          >
            {section.title}
          </button>
        ))}
      </nav>
      <div
        ref={scroller}
        onScroll={syncCurrent}
        className="relative min-w-0 flex-1 overflow-auto"
      >
        <div className="mx-auto max-w-4xl space-y-5 p-6">
          {sections.map((section) => (
            <div
              key={section.id}
              id={`settings-${section.id}`}
              className="scroll-mt-6"
            >
              <Section
                title={section.title}
                titleId={`settings-${section.id}-title`}
                description={section.description}
                actions={section.actions}
                flush
              >
                {section.body}
              </Section>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AppearanceRows() {
  const theme = useAppearance((state) => state.theme);
  const setTheme = useAppearance((state) => state.setTheme);
  return (
    <SettingRow label="主题" hint="也可在标题栏右侧切换">
      <Segmented
        label="主题"
        value={theme}
        options={THEME_OPTIONS}
        onChange={setTheme}
      />
    </SettingRow>
  );
}
