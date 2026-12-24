import type {TextRange} from "../../../types";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import type {CanonicalBoundary} from "../../../canonical/course";
/** A calendar day counted from the local civil date of the original order;
 * never 24 hours from its clock. Shared by ordinal and deictic references. */
export function civilDayStart(offset:number,range:TextRange):HpsgScheduleFeature {
 return {treatmentStartOffsetDays:offset,phaseStartReference:"treatment-day-start",sourceRanges:[range]};
}
export function civilDayEdge(offset:number):CanonicalBoundary {
 return {anchor:"treatment-day-start",displacement:{value:offset,code:"d",unit:"d"}};
}
