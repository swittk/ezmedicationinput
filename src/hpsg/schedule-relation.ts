import type { HpsgDaughterRelation, HpsgSign } from "./signature";
import type { HpsgClauseContext } from "./rule-context";
import { isNativeUnificationContext } from "./native-unification-context";
import { administrationMeasure, calendarDisjunction, BoundaryTiming, implicitScheduleBoundary, independentTiming,
  pendingConditionalTarget, pendingMedicationCalendarTarget } from "./unification";

// Both sides can supply a position and constrain the opposite position.
// Reserve the fourth bit for the Dose selected by a calendar or guard.
const dosePosition = 8;
const fields = 4;
const mask = BoundaryTiming.Independent | dosePosition;

function project(sign: HpsgSign, left: boolean): number | undefined {
  const value = sign.synsem;
  // Rate and duration arguments may absorb a delimiter when their
  // complementary Amount is selected. Keep those dependent pairs live.
  if (administrationMeasure(value)) return;
  const edge = implicitScheduleBoundary(sign, left);
  const timing = independentTiming(value);
  const dose = value.head.dose && value.head.dose.attachmentClass !== "procedure";
  const target = (value.cont.clinicalAdjunct || value.valence.instructionWithholding?.length) &&
    (pendingConditionalTarget(value, !left) || pendingMedicationCalendarTarget(sign) &&
      !(left && calendarDisjunction(sign)));
  const excludes = edge | (target ? dosePosition : 0);
  const offers = timing | (dose ? dosePosition : 0);
  return (excludes << fields | offers) || undefined;
}

/** Resolve the independent boundary, guarded calendar and position
 * obligations on typed daughter domains before enumerating members. */
export function scheduleDaughterRelation(context: HpsgClauseContext): HpsgDaughterRelation | undefined {
  if (!isNativeUnificationContext(context.deps)) return;
  return {
    left: sign => project(sign, true),
    right: sign => project(sign, false),
    admits(left, right) {
      const a = left as number, b = right as number;
      return !((a >> fields & b | b >> fields & a) & mask);
    }
  };
}
