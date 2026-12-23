import type { FhirPeriodUnit } from "../types";
import type { clinicalDurationAt } from "./lexical-classes";



export type EventOffsetQuantity = {
  value: number;
  unit: FhirPeriodUnit;
  bound: "minimum" | "maximum" | undefined;
  next: number;
  comparator?: NonNullable<ReturnType<typeof clinicalDurationAt>>["comparator"];
  ranged?: boolean;
  minutes?: number;
};


/** An unshifted Time is one position, not a missing displacement to
 * copy from its sibling. A scalar offset cannot encode distinct positions. */
export function distinctPositionOffsets(positions: readonly { quantity?: EventOffsetQuantity }[]): boolean {
  const first = positions[0]?.quantity;
  let different = false;
  for (const { quantity } of positions) {
    if (quantity && quantity.minutes === undefined) return false;
    if (quantity?.minutes !== first?.minutes || quantity?.bound !== first?.bound) different = true;
  }
  return different;
}
