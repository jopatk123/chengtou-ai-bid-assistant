import { useQuery } from "@tanstack/react-query";
import { businessFillOptions } from "../../../../queries/businessFill";
import { pricingOptions } from "../../../../queries/pricing";
import { ruleTablesOptions } from "../../../../queries/ruleTables";
import { writingWordCountOptions } from "../../../../queries/writingWordCount";
import { sectionBatchKey } from "../../../../queries/sectionBatch";
import { queueFor } from "../template/business-review";

export function WritingSummary({
  projectId,
  confirmed,
  view,
  onSwitch,
}: {
  projectId: string;
  confirmed: boolean;
  view: "business" | "technical";
  onSwitch: (view: "business" | "technical") => void;
}) {
  const counts = useQuery(writingWordCountOptions(projectId));
  const business = useQuery({
    ...businessFillOptions(projectId),
    enabled: confirmed,
    refetchInterval: (query) =>
      query.state.data?.latest?.status === "running" ? 1500 : false,
  });
  const pricing = useQuery({
    ...pricingOptions(projectId),
    enabled: confirmed,
  });
  const rules = useQuery({
    ...ruleTablesOptions(projectId),
    enabled: confirmed,
  });
  const batch = useQuery({
    queryKey: sectionBatchKey(projectId),
    queryFn: () => window.projects.readSectionBatch(projectId),
    enabled: view === "business",
    refetchInterval: (q) => (q.state.data?.status === "running" ? 1500 : false),
  });
  const sections = counts.data?.sections;
  const fields = business.data?.values;
  const ready = sections?.filter((item) => item.status === "counted").length;
  const tasks = fields?.filter(
    (field) => queueFor(field) && queueFor(field) !== "签章",
  ).length;
  const signatures = fields?.filter(
    (field) => queueFor(field) === "签章",
  ).length;
  const pending = rules.data?.tables.filter(
    (item) => item.needsReview || item.status !== "confirmed",
  ).length;
  const progress =
    batch.data?.status === "running" ? batch.data.items : undefined;
  function jump(id: string) {
    onSwitch("business");
    requestAnimationFrame(() =>
      document.getElementById(id)?.scrollIntoView({ block: "start" }),
    );
  }
  return (
    <div
      className="flex flex-wrap items-center gap-3 text-xs text-fg-muted"
      aria-label="写作进度"
    >
      {sections && (
        <button
          className="hover:text-accent-text"
          type="button"
          onClick={() => onSwitch("technical")}
        >
          已采用 {ready}/{sections.length} 节
          {progress &&
            " · 生成中 " +
              progress.filter((item) => item.status === "completed").length +
              "/" +
              progress.length}
        </button>
      )}
      {confirmed && fields && (
        <button
          className="hover:text-accent-text"
          type="button"
          onClick={() => jump("business-tasks")}
        >
          商务待办 {tasks} · 签章 {signatures}
        </button>
      )}
      {confirmed && pricing.data && (
        <button
          type="button"
          className="hover:text-accent-text"
          onClick={() => jump("business-prices")}
        >
          {pricing.data.summary.confirmedByUser ? "报价已确认" : "报价待确认"}
        </button>
      )}
      {confirmed && rules.data && (
        <button
          type="button"
          className="hover:text-accent-text"
          onClick={() => jump("business-rules")}
        >
          {rules.data.tables.length ? "规则表待核 " + pending : "规则表未生成"}
        </button>
      )}
    </div>
  );
}
