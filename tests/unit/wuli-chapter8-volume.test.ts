import { expect, test } from "vitest";
import { volumeInspection } from "../../scripts/wuli-chapter8-inspect";

test("投标函核对从致招标人起算，不被目录条目截断", () => {
  const xml =
    "目录2.  一、投标函3.  二、投标函附录" +
    "致：晋江永佳置业有限公司愿意以人民币（大写）贰亿零玖佰捌拾陆万元整（￥209860000.00元）的投标总报价，工期768日历天，将派出黄启铭" +
    "二、投标函附录" +
    "分部分项工程拟派项目管理机构施工员<w:drawing/>施工组织设计晋建施招20260922030";
  const inspect = volumeInspection(xml);
  expect(inspect).toMatchObject({
    purchaser: true,
    bidNo: true,
    totalInLetter: true,
    durationInLetter: true,
    managerInLetter: true,
    blankInLetter: false,
    parts: true,
    staffTable: true,
    drawings: 1,
    org: true,
  });
});
