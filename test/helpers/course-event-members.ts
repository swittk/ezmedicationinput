import type { CanonicalAdministration, CanonicalStage } from "../../src";

/** Each assertion inspects both possible owners of the original boundary. */
export function courseEventMembers(stages: readonly CanonicalStage[]) {
  const members: { a: CanonicalAdministration; stage: CanonicalStage }[] = [];
  for (const stage of stages)
    for (const a of stage.administrations) members.push({a, stage});
  return members;
}
