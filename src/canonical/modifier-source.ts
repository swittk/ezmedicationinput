import {compactProjectionFingerprint} from "../dosage-course";
import type {CanonicalCycleDayConstraint} from "../types";

/** A local source receipt is issued by a selected grammatical operation, not
 * a wire decoder. Only the submitted modifier and its authored words are
 * compared. Its owner does not establish source agreement for the dosage. */
export function selectedModifierSource(facts:readonly unknown[],text:string):string {
  return compactProjectionFingerprint([facts,text]);
}
export function cycleSourceAgreement(c:CanonicalCycleDayConstraint):boolean|undefined {
  return c.sourceBaseline===undefined?undefined:c.sourceBaseline===selectedCycleSource(c);
}
export function selectedCycleSource(c:CanonicalCycleDayConstraint):string {
  return selectedModifierSource([c.days,c.startDay,c.maxTreatmentDays,c.periodDays,c.cycles,c.anchor,
    c.reason,c.cycleConcept,c.dayOneEvent,c.dayOneSourceText,...(c.dayRanges?[c.dayRanges]:[])],c.sourceText);
}
