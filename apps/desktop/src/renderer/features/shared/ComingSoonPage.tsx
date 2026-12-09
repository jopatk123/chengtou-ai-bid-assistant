import type { LucideIcon } from "lucide-react";
import { Badge } from "../../components/Badge";
import { EmptyState } from "../../components/EmptyState";
import { PageHeader } from "./PageHeader";

type ComingSoonPageProps = {
  icon: LucideIcon;
  title: string;
  description: string;
  milestone: string;
};

export function ComingSoonPage({
  icon,
  title,
  description,
  milestone,
}: ComingSoonPageProps) {
  return (
    <div className="flex h-full flex-col">
      <PageHeader title={title} />
      <div className="flex flex-1 items-center justify-center">
        <EmptyState
          icon={icon}
          title={`${title}尚未开放`}
          description={description}
          actions={<Badge outline>计划于工作包 {milestone} 实现</Badge>}
        />
      </div>
    </div>
  );
}
