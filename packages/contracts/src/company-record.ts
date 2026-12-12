/** 按明确的表头取值。未列入的列（金额、联系方式、图片路径、评分等）不拼接到事实。 */
export function companyRecordReader(headers: string[]) {
  if (new Set(headers).size !== headers.length) return;
  const has = (...keys: string[]) => keys.every((k) => headers.includes(k));
  const read = (row: string[], name: string) =>
    row[headers.indexOf(name)] ?? "";
  const details = (row: string[], names: string[]) =>
    names.flatMap((name) => {
      const value = read(row, name);
      return value && value !== "—" && value !== "【待填写】"
        ? [name + "：" + value]
        : [];
    });
  if (
    headers.length === 2 &&
    ["字段", "项", "事实名"].includes(headers[0]) &&
    ["内容", "取值", "统一口径"].includes(headers[1])
  )
    return (row: string[]) => row;
  if (
    has("角色", "姓名") &&
    ["专业", "工作年限", "证书", "证书与得分点"].some((k) =>
      headers.includes(k),
    )
  )
    return (row: string[]) => {
      const name = read(row, "姓名"),
        role = read(row, "角色");
      if (!name || !role) return [];
      const fields = details(row, ["专业", "工作年限", "证书"]);
      const certificates = read(row, "证书与得分点")
        .split(/[（(][^（）()]*\d+(?:\.\d+)?\s*分/u)[0]
        .trim();
      if (
        certificates &&
        !/得分|满分|评分|\d+\s*分/u.test(certificates) &&
        !read(row, "证书")
      )
        fields.push("证书：" + certificates);
      return [role + " · " + name, ["姓名：" + name, ...fields].join("；")];
    };
  if (has("项目名称", "采购人", "履行时间"))
    return (row: string[]) => {
      const name = read(row, "项目名称");
      return [
        name ? "业绩 · " + name : "",
        details(row, ["采购人", "履行时间"]).join("；"),
      ];
    };
  if (
    has("类型", "名称") &&
    (has("对应评审项") || has("有效期") || has("发证机构"))
  )
    return (row: string[]) => {
      const type = read(row, "类型"),
        name = read(row, "名称");
      if (!type || !name) return [];
      return [
        type + " · " + name,
        [
          "登记名称：" + name,
          ...details(row, ["发证机构", "有效期"]),
          "【待复核：核对原件】",
        ].join("；"),
      ];
    };
}
