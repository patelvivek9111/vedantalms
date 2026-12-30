export type MarkGroup = { name: string; weight: number };

/** Where a marked discussion counts: the course's own groups. "Discussions" stays only as a choice outside the total. */
export function discussionGroupOptions(groups: MarkGroup[] = [], current?: string) {
  const options = groups.map((g) => ({ value: g.name, label: `${g.name} (${g.weight}%)` }));
  const extra = [...new Set(['Discussions', current || 'Discussions'])].filter((name) => !groups.some((g) => g.name === name));
  return [...options, ...extra.map((name) => ({ value: name, label: groups.length ? `${name} (not in the course total)` : name }))];
}

/** The course's discussion group if it has one, or its first group, so the mark counts unless the teacher says otherwise. */
export const defaultDiscussionGroup = (groups: MarkGroup[] = []) =>
  (groups.find((g) => /discuss/i.test(g.name)) || groups[0])?.name || 'Discussions';
