/** Says whether `tag` (such as v1.2.0) is later than `current`. Anything that is not a plain version never is. */
export function newer(tag: string, current: string) {
  const parts = (s: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(s)?.slice(1).map(Number), a = parts(tag), b = parts(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
