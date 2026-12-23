import {getUnitCategory} from "../../../utils/units";
import type {HpsgClinicalQuantityFeature as Clinical,HpsgDoseFeature as Dose} from "../../../hpsg/signature";
import type {Source} from "../action/terms";
/** Original dimensional expression travels with the exactly selected dose.
 * It is not a per-dose quantity/rate until a real grammar rule discharges it. */
export interface PeriodDose extends Dose {readonly periodTotal?:Clinical}
export interface Division {readonly source:Source;readonly count?:number}
export function dimension(unit:string){const c=getUnitCategory(unit);return c!=="other"?c:unit==="[iU]"||unit==="U"?"biologic-activity" as const:"administration-unit" as const;}
