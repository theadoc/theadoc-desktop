/** Up to three ids: `keep` first, then random others, preferring ids outside `avoid`. */
export function sample(ids, keep = [], avoid = []) {
  const rest = ids.filter((id) => !keep.includes(id))
    .map((id) => [avoid.includes(id), Math.random(), id])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([, , id]) => id);
  return [...keep, ...rest].slice(0, 3);
}
