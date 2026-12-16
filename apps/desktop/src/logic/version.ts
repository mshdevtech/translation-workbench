// Version numbers for the update check (M8 item 1): "0.2.0", "v0.3.1". Pre-release parts after
// "-" count as older than the release itself.

function parts(v: string): { nums: number[]; pre: boolean } | undefined {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(-[\w.]+)?$/.exec(v.trim());
  if (!m) return undefined;
  return { nums: [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)], pre: m[4] !== undefined };
}

/** True when `latest` is a newer version than `current`; false when either cannot be read. */
export function isNewer(latest: string, current: string): boolean {
  const a = parts(latest);
  const b = parts(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a.nums[i] !== b.nums[i]) return a.nums[i]! > b.nums[i]!;
  return b.pre && !a.pre;
}
