/** 文档内的绘图编号与部件关系编号是两套独立的序列。 */
export function lastDrawingId(xml: string) {
  let last = 0;
  for (const match of xml.matchAll(
    /<wp:docPr\b[^>]*?\sid\s*=\s*["'](\d+)["']/g,
  ))
    last = Math.max(last, Number(match[1]));
  return last;
}

export function imageRelationships(xml: string) {
  const relationships = new Map<string, string>();
  for (const [tag] of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId\s*=\s*["']([^"']+)["']/.exec(tag)?.[1];
    if (id) relationships.set(id, tag);
  }
  return relationships;
}

export function openRelationships(xml: string) {
  return xml.replace(
    /<Relationships\b([^>]*)\/>/,
    "<Relationships$1></Relationships>",
  );
}
