import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,literal,oneOf,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import {occurrenceSource,type CompositionMember} from "../../domain";
import type {AdviceArgument,AdviceFrame} from "../../../types";
import {flag,measuredMemberPort,negativeLicense,type MeasuredFrontier,type NegativeLicense} from "../action/certified-ports";
import {unmeasuredTreatment} from "../action/undosed";
import {postposedTime,preposedTime} from "./intersection";
import {realizeOwnedTime} from "./owned-time";
/** A discontinued or wholly independent warning is not an exposed
 * prescription. A true unquantified Method still owns its own schedule;
 * its original frame is not converted into an Amount or repeat antecedent. */
type F={state:"measured"|"unmeasured";before:boolean;after:boolean;qualified:boolean;negative:NegativeLicense};
const layout={state:oneOf("measured","unmeasured"),before:flag,after:flag,qualified:flag,negative:negativeLicense};
type Original={member:CompositionMember;owner:AdviceFrame|AdviceArgument};
export const heldPrescription=boundedPort<F,Original>("time.exterior-prescription",layout);
const timed=boundedPort<F,CompositionMember>("time.filled-exterior-prescription",layout);
const transport=(f:typeof fromLeft)=>({state:f("state"),before:f("before"),after:f("after"),qualified:f("qualified"),negative:f("negative")});
export function externalPrescriptionTime(measuredOutput:Port<MeasuredFrontier,CompositionMember>){return [
 deriveUnary({id:"time.expose-selected-amount",input:measuredMemberPort,out:heldPrescription,requires:[is(slot(measuredMemberPort,"timeAuthority"),"external-member")],
  assign:{...transport(fromLeft),state:literal("measured")},selectedInputs:"left",realize:(_f,m)=>({member:m.value,owner:occurrenceSource(m.value.administration!)})}),
 deriveBinary({id:"time.positive-holder-postposed",left:heldPrescription,right:postposedTime,out:timed,
  leftRequires:[is(slot(heldPrescription,"after"),true)],assign:transport(fromLeft),selectedInputs:"both",realize:(_f,m,t)=>realizeOwnedTime(m.value.member,t.value,m.value.owner,"administration")}),
 deriveBinary({id:"time.positive-holder-fronted",left:preposedTime,right:heldPrescription,out:timed,
  rightRequires:[is(slot(heldPrescription,"before"),true)],assign:transport(fromRight),selectedInputs:"both",realize:(_f,t,m)=>realizeOwnedTime(m.value.member,t.value,m.value.owner,"administration")}),
 deriveUnary({id:"time.timed-selected-amount",input:timed,out:measuredOutput,requires:[is(slot(timed,"state"),"measured")],
  assign:{kind:literal("measured"),timeAuthority:literal("external-member"),before:fromLeft("before"),after:fromLeft("after"),qualified:fromLeft("qualified"),negative:fromLeft("negative")},selectedInputs:"left",realize:(_f,m)=>m.value}),
 deriveUnary({id:"time.timed-unmeasured-treatment",input:timed,out:unmeasuredTreatment,requires:[is(slot(timed,"state"),"unmeasured")],assign:{},selectedInputs:"left",realize:(_f,m)=>m.value})
];}
