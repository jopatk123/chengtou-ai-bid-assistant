/**
 * 列名同义词。真实政府采购标书的评分表常写「评标项目 | 评标分值 | 评标方法描述」，
 * 而不是「评分项 | 分值 | 评分标准」；同一份文件里还可能拆成技术、商务多张表。
 */
const nameColumns = [
  "技术评分项",
  "评分项",
  "评分因素",
  "评分项目",
  "评标项目",
  "评审项目",
  "评标因素",
  "评审因素",
  "评分内容",
  "评审内容",
];
const pointsColumns = [
  "分值",
  "满分",
  "最高分",
  "分值（分）",
  "标准分值",
  "评标分值",
  "评审分值",
  "权重分值",
];
const criterionColumns = [
  "评分标准",
  "评分细则",
  "评审标准",
  "评标方法描述",
  "评审方法描述",
  "评分方法",
  "评标方法",
  "评分说明",
  "评审说明",
];
interface TableColumns {
  nameCol: number;
  pointsCol: number;
  criterionCol: number;
  category: number;
  explicit: boolean;
}

function tableColumns(header: string[]): TableColumns {
  if (header.join("|") === "评分项目|评分因素|评审内容|分值")
    return {
      nameCol: 1,
      pointsCol: 3,
      criterionCol: 2,
      category: 0,
      explicit: false,
    };
  const find = (candidates: string[]) =>
    header.findIndex((cell) => candidates.includes(cell));
  const nameCol = find(nameColumns);
  return {
    nameCol,
    pointsCol: find(pointsColumns),
    criterionCol:
      header.filter((cell) => criterionColumns.includes(cell)).length === 1
        ? find(criterionColumns)
        : -1,
    category: find(["评分类别", "评审类别", "评分类型", "类别"]),
    explicit: header.includes("技术评分项"),
  };
}

/** 合并的表名和空行可出现在列名之前，行号仍按原表计算。 */
export function scoreHeader(rows: string[][]) {
  for (const [index, row] of rows.entries()) {
    const cells = row.map((cell) => cell.trim());
    const columns = tableColumns(cells);
    if (columns.nameCol >= 0) return { ...columns, index };
    if (cells.filter(Boolean).length > 1) break;
  }
  return null;
}
