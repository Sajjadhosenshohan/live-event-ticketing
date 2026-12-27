// No-lonely-seat rule for one row. `taken` is indexed by position in the row (walls at both ends).
const lonely = (taken: boolean[], i: number) =>
  !taken[i] && (i === 0 || taken[i - 1]) && (i === taken.length - 1 || taken[i + 1]);

export type Violation = { rule: string; seats: string[]; message: string };

export function lonelyViolations(row: { label: string; taken: boolean }[], selected: Set<string>): Violation[] {
  const before = row.map((s) => s.taken);
  const after = row.map((s) => s.taken || selected.has(s.label));
  // D2: a seat may be left alone when it is the last free seat in the row
  if (after.filter((t) => !t).length <= 1) return [];
  return row
    .filter((_, i) => lonely(after, i) && !lonely(before, i))
    .map((s) => ({ rule: "NO_LONELY_SEAT", seats: [s.label], message: `This selection leaves ${s.label} alone` }));
}
