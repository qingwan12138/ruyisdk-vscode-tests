export function searchStatus(
  rows: Map<number, string>,
  total: number,
  target: string,
) {
  const ids = new Set(rows.values());
  if (ids.has(target)) return "found";
  if (!total || rows.size !== total || ids.size !== total) return "incomplete";
  for (let i = 1; i <= total; i++) if (!rows.has(i)) return "incomplete";
  return "absent";
}
