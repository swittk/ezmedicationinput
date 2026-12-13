import { AdviceArgumentRole, type AdviceArgument } from "../types";
import type { HpsgClockDaughter } from "./signature";

/** Intersect inside each eligible Clock. A value on one daughter cannot
 * borrow the normalized Time argument of a different daughter. */
export function signedAdministrationClocks(
  daughters: readonly HpsgClockDaughter[] | undefined,
  accepts?: (daughter: HpsgClockDaughter) => boolean
): Set<string> {
  const result = new Set<string>();
  const times = new Map<readonly AdviceArgument[], Set<string>>();
  const values = new Map<readonly string[], Set<string>>();
  const joined = new Map<Set<string>, Set<Set<string>>>();
  for (const daughter of daughters ?? []) {
    if (daughter.selectedScope !== "administration" || accepts && !accepts(daughter)) continue;
    const args = daughter.arguments, points = daughter.values;
    if (!args?.length || !points.length) continue;
    let normalized = times.get(args);
    if (!normalized) {
      times.set(args, normalized = new Set());
      for (const arg of args) if (arg.role === AdviceArgumentRole.Time) {
        const time = arg.normalized;
        if (time !== undefined) normalized.add(time);
      }
    }
    if (points.length === 1) {
      if (normalized.has(points[0])) result.add(points[0]);
      continue;
    }
    let lexical = values.get(points);
    if (!lexical) values.set(points, lexical = new Set(points));
    let seen = joined.get(lexical);
    if (!seen) joined.set(lexical, seen = new Set());
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    const smaller = lexical.size < normalized.size ? lexical : normalized;
    for (const time of smaller) if (lexical.has(time) && normalized.has(time)) result.add(time);
  }
  return result;
}
