import { type HpsgSynsem, type HpsgDurationComplement, type HpsgScheduleFeature, type HpsgTemporalValence } from "./signature";
import { AdviceRelation, FhirPeriodUnit } from "../types";



export function singleDurationComplement(
  temporal: HpsgTemporalValence | undefined, kind: HpsgDurationComplement["kind"]
): HpsgDurationComplement | undefined {
  let selected: HpsgDurationComplement | undefined;
  if (temporal?.durations) for (const value of temporal.durations) if (value.kind === kind) {
    if (selected) return;
    selected = value;
  }
  return selected;
}


/** One independently governed scalar treatment length. An administration
 * runtime, a qualified range or the origin of a following phase is not this fact. */
export function explicitScalarTreatmentCourse(synsem: HpsgSynsem): HpsgDurationComplement | undefined {
  const course = singleDurationComplement(synsem.valence.temporal, "duration"), schedule = synsem.head.schedule;
  if (course?.relation === AdviceRelation.For && !course.selectedScope && !course.pairedRange &&
      !course.timingReference && !course.phaseOrigin && !course.treatmentOrigin && !course.followsCourse &&
      schedule?.duration !== undefined && schedule.durationUnit && schedule.durationMax === undefined && !schedule.durationComparator)
    return course;
}


/** A civil interval carries its measure on the selected schedule and its origin
 * on the actual temporal daughter. No elapsed-unit conversion supplies an origin. */
export function selectedRelativePhaseInterval(synsem: HpsgSynsem): {
  interval: NonNullable<HpsgScheduleFeature["relativeAdministrationInterval"]>;
  daughter: HpsgDurationComplement;
} | undefined {
  const interval = synsem.head.schedule?.relativeAdministrationInterval;
  if (!interval || interval.unit !== FhirPeriodUnit.Month ||
      !Number.isInteger(interval.value) || interval.value <= 0 || !synsem.valence.temporal) return undefined;
  const daughter = singleDurationComplement(synsem.valence.temporal, "relative-interval");
  return daughter?.phaseOrigin ? { interval, daughter } : undefined;
}
