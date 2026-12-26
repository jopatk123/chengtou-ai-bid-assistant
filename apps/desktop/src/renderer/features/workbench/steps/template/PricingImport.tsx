import { useState } from "react";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { priceTables, parsePrices, type PriceTable } from "./pricing-import";
import { multiplyToFen, formatFen } from "@chengtou/contracts";

export function PricingImport({
  projectId,
  refresh,
  close,
}: {
  projectId: string;
  refresh: () => Promise<unknown>;
  close: () => void;
}) {
  const [tables, setTables] = useState<PriceTable[]>([]);
  const [index, setIndex] = useState(0);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const table = tables[index] ?? {
    label: "粘贴",
    rows: text.split(/\r?\n/).map((line) => line.split("\t")),
    tender: false,
  };
  const { items, errors } = parsePrices(table);
  async function load(tender: boolean) {
    setBusy(true);
    setError("");
    try {
      let found: PriceTable[];
      if (tender) {
        const range = await window.projects.previewRange(projectId);
        if (!range.version) throw new Error("请先确认招标工作范围。");
        found = range.copy.files.flatMap((file) =>
          priceTables(file.blocks, file.name, true),
        );
      } else {
        const blocks = await window.projects.pickPricingWorkbook();
        if (!blocks) return;
        found = priceTables(blocks, "Excel", false);
      }
      if (!found.length)
        throw new Error("没有找到含项目名称和工程量或合价的表格。");
      setTables(found);
      setIndex(0);
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "无法读取表格。");
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    try {
      await window.projects.appendPricingItems(projectId, items);
      close();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "未能导入分项。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      wide
      title="导入报价分项"
      description="可读取招标清单、Excel 工作表或粘贴含表头的单元格。追加到现有分项，导入后需重新确认报价。"
      footer={
        <>
          <Button disabled={busy} onClick={close}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={busy || !items.length || !!errors.length || !!error}
            onClick={() => void save()}
          >
            追加 {items.length} 项
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex gap-2">
          <Button disabled={busy} onClick={() => void load(true)}>
            提取招标清单
          </Button>
          <Button disabled={busy} onClick={() => void load(false)}>
            选择 Excel 文件
          </Button>
        </div>
        <textarea
          aria-label="粘贴报价表"
          disabled={busy}
          placeholder="从表格粘贴。服务标：分项名称、数量、单价。施工已标价清单：项目编码、项目名称、项目特征、计量单位、工程量、综合单价、合价。"
          className="w-full rounded border border-line p-2"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setTables([]);
            setError("");
          }}
        />
        {!!tables.length && (
          <select
            aria-label="选择报价表"
            className="w-full"
            disabled={busy}
            value={index}
            onChange={(e) => {
              setIndex(Number(e.target.value));
              setError("");
            }}
          >
            {tables.map((t, i) => (
              <option key={i} value={i}>
                {t.label}
              </option>
            ))}
          </select>
        )}
        {table.tender ? (
          <p>仅提取名称、规格、单位和数量。招标限价不会作为投标单价。</p>
        ) : (
          <p>
            仅识别元为单位的单价，公式读取 Excel
            保存的缓存值。空单价可稍后补填。
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {(text || tables.length > 0) && errors.length > 0 && (
          <p role="alert" className="text-stale-fg">
            {errors.slice(0, 4).join(" ")}
          </p>
        )}
        {!!items.length && (
          <div className="max-h-64 overflow-auto">
            <table className="w-full text-left">
              <thead>
                <tr>
                  {[
                    "分项名称",
                    "规格",
                    "单位",
                    "数量",
                    "单价",
                    "金额（元）",
                  ].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((item, i) => (
                  <tr key={i}>
                    {[
                      item.name,
                      item.spec,
                      item.unit,
                      item.quantity,
                      item.unitPrice,
                      formatFen(multiplyToFen(item.quantity, item.unitPrice)),
                    ].map((v, j) => (
                      <td key={j}>{v || "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Dialog>
  );
}
