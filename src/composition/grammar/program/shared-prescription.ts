import {boundedPort,deriveUnary,literal,oneOf} from "../../bounded";
import type {CompositionMember,CompositionProgram} from "../../domain";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

import {positiveMeasuredTerm} from "./completion";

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

/** A measured constituent distributed by one original owner. It can be one
 * operand of another conjunction, and independently a target of a restriction.
 * Neither path can project an amount from a rival branch. A completed outer
 * medication coordination or a singular antecedent cannot re-enter here. */
export const distributedPrescription=boundedPort<{},SharedPrescription>("program.distributed-prescription",{});
export const publishDistributed=[
 deriveUnary({id:"program.distributed-restriction-target",input:distributedPrescription,out:sharedPrescription,assign:{plural:literal(true)},selectedInputs:"left",realize:(_f,p)=>p.value}),
 deriveUnary({id:"program.publish-shared-alternatives",input:distributedPrescription,out:positiveMeasuredTerm,assign:{plural:literal(true),qualified:literal(false),singularImmediate:literal(false)},selectedInputs:"left",realize:(_f,p)=>p.value.realize()})
];
