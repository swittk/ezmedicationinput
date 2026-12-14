import type { CanonicalScheduleExpr } from "../types";

/** Project alternatives already selected by the grammar; no clause scope is inferred here. */
export function eventAlternativeScheduleProjections(
  schedule: CanonicalScheduleExpr, allowanceSourceId: string, targetIndex?: number, asNeeded = false
): Array<{ schedule: CanonicalScheduleExpr; alternativeIndex?: number }> | undefined {
  const alternatives = schedule.eventAlternatives;
  if (!alternatives?.length) return undefined;
  const base = { ...schedule, eventAlternatives: undefined };
  const projections: Array<{ schedule: CanonicalScheduleExpr; alternativeIndex?: number }> = [];
  const independent = Boolean(base.when?.length || base.timeOfDay?.length);
  if (independent) projections.push({ schedule: base });
  for (let alternativeIndex = 0; alternativeIndex < alternatives.length; alternativeIndex++) {
    const selected = { ...base, when: undefined, timeOfDay: undefined,
      offset: undefined, offsetMin: undefined, offsetMax: undefined,
      sharedCount: alternatives[alternativeIndex].count === undefined ? base.sharedCount : undefined,
      ...alternatives[alternativeIndex] };
    // Concurrent positions and a selected option partition one administration;
    // they do not each acquire its complete finite allowance or ceiling.
    // A selected option may already own its finite NEXT-position count.
    // Independently located positions keep their own counts in that case.
    if (independent && alternatives[alternativeIndex].count === undefined)
      sharePartitionedAdministrationAllowance(base, selected, allowanceSourceId, targetIndex, asNeeded);
    projections.push({ schedule: selected, alternativeIndex });
  }
  return projections;
}

function sharePartitionedAdministrationAllowance(
  owner: CanonicalScheduleExpr, daughter: CanonicalScheduleExpr,
  sourceId: string, targetIndex?: number, asNeeded = false
): void {
  if (!asNeeded && owner.count === undefined && owner.countMax === undefined && !owner.sharedCount &&
      !owner.occurrenceCap && !owner.maxDosePerPeriod?.length && !owner.maxDosePerAdministration?.length) return;
  let shared = owner.sharedCount ?? {
    groupId: targetIndex === undefined ? sourceId : `${sourceId}:target:${targetIndex}`,
    count: owner.count, countMax: owner.countMax
  };
  if (!shared.sameAdministration) shared = { ...shared, sameAdministration: true };
  owner.sharedCount = daughter.sharedCount = shared;
  delete owner.count; delete owner.countMax;
  delete daughter.count; delete daughter.countMax;
}
