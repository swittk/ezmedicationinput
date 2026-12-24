import {boundedPort,oneOf} from "../../bounded";
import type {CompositionMember,CompositionProgram} from "../../domain";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

/** A single source administration, possibly distributed over alternate times.
 * Independent medication choices cannot produce this witness. The mapper is
 * selected-output algebra: it never receives an earlier program to search. */
export interface PrescriptionModifier {
 readonly apply:(m:CompositionMember,time:HpsgScheduleFeature|undefined)=>CompositionMember|undefined;
 /** The signed wording still belongs to the common owner when none of the
  * offered times intersects its concrete calendar. Never create a visit. */
 readonly unmatched:(m:CompositionMember)=>CompositionMember;
}
export interface SharedPrescription {
 readonly realize:(modifier?:PrescriptionModifier)=>CompositionProgram;
}
export const sharedPrescription=boundedPort<{plural:boolean},SharedPrescription>("program.shared-prescription",{plural:oneOf(false,true)});
