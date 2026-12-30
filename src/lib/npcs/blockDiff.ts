/** What differs between the printed lines of two stat blocks (plan 20261229_plan_npc_like_characters.md, phase 4) */

export interface BlockLine {
  /** Lines with the same key are compared, the first with the first, the second with the second */
  key: string;
  label: string;
  text: string;
}

export interface LineDifference {
  id: string;
  label: string;
  /** Null when that side has no such line */
  mine: string | null;
  theirs: string | null;
}

/** Every line once, those only the second one has at the end of their group (the part of the key before "/") */
export function differingLines(mine: readonly BlockLine[], theirs: readonly BlockLine[]): LineDifference[] {
  const numbered = (lines: readonly BlockLine[]) => {
    const seen = new Map<string, number>();
    return new Map(
      lines.map((line) => {
        const count = (seen.get(line.key) ?? 0) + 1;
        seen.set(line.key, count);
        return [`${line.key}#${count}`, line] as const;
      }),
    );
  };
  const [own, other] = [numbered(mine), numbered(theirs)];
  const groupOf = (id: string) => id.split('/', 1)[0];
  const ids = [...own.keys()];
  for (const id of other.keys()) {
    if (own.has(id)) continue;
    const last = ids.findLastIndex((known) => groupOf(known) === groupOf(id));
    if (last < 0) ids.push(id);
    else ids.splice(last + 1, 0, id);
  }
  return ids.flatMap((id) => {
    const [a, b] = [own.get(id), other.get(id)];
    return a?.text === b?.text ? [] : [{ id, label: (a ?? b)!.label, mine: a?.text ?? null, theirs: b?.text ?? null }];
  });
}
