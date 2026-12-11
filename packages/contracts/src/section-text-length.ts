const han = /\p{Script=Han}/u;
const letterOrNumber = /[\p{L}\p{N}]/u;
const combiningMark = /\p{M}/u;

/** Count prose only: each Han character, or each run of other letters/numbers. */
export function countSectionText(paragraphs: readonly string[]): number {
  let units = 0;
  for (const paragraph of paragraphs) {
    let inRun = false;
    for (const char of paragraph) {
      if (letterOrNumber.test(char)) {
        if (han.test(char)) {
          units++;
          inRun = false;
        } else if (!inRun) {
          units++;
          inRun = true;
        }
      } else if (!combiningMark.test(char)) {
        inRun = false;
      }
    }
  }
  return units;
}
