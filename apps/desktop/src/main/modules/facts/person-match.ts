import type { LibraryEmployee } from "@chengtou/contracts";

/** 资格要求里参与比对的部分。 */
export interface PersonQualification {
  certificates: readonly string[];
  titleKeyword: string | null;
  minYears: number | null;
}

type EmployeeQualification = Pick<
  LibraryEmployee,
  "title" | "yearsExperience" | "certificates"
>;

/**
 * 员工与资格要求的差距；全部满足时为空数组。
 * 证书按去除首尾空白后的全等比对，员工在资信库里的岗位角色不参与比对：
 * 招标要求的是投标角色，员工角色只是资信库的分类。
 */
export function personGaps(
  requirement: PersonQualification,
  employee: EmployeeQualification,
): string[] {
  const gaps: string[] = [];
  const owned = employee.certificates.map((item) => item.trim());
  for (const certificate of requirement.certificates) {
    const wanted = certificate.trim();
    if (!owned.includes(wanted)) gaps.push(`缺少证书：${wanted}`);
  }
  const keyword = requirement.titleKeyword?.trim();
  if (keyword && !(employee.title ?? "").includes(keyword))
    gaps.push(`职称未包含「${keyword}」`);
  if (requirement.minYears !== null) {
    if (employee.yearsExperience === null)
      gaps.push(`未填写工作年限，要求不少于 ${requirement.minYears} 年`);
    else if (employee.yearsExperience < requirement.minYears)
      gaps.push(
        `工作年限 ${employee.yearsExperience} 年，少于要求的 ${requirement.minYears} 年`,
      );
  }
  return gaps;
}
