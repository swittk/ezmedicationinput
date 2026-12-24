import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,literal,oneOf,slot} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {occurrenceSource,type CompositionMember} from "../../domain";
import type {AdviceArgument,AdviceFrame} from "../../../types";
import {copySelectedAddress,selectedAddressLayout,type SelectedAddress,flag,measuredMemberPort,negativeLicense,type MeasuredFrontier,type NegativeLicense} from "../action/certified-ports";
import {unmeasuredTreatment} from "../action/undosed";
import {activityArgument,bindActivity} from "../nominal/activity";
import type {LocalNominal} from "../action/terms";
import {postposedTime,preposedTime} from "./intersection";
import {realizeOwnedTime} from "./owned-time";
import type {TimeValue} from "./values";
/** A completed prescription can still select local adjuncts on its exposed
 * side. Only its producer can supply an actual writable Action. A headless
 * dose owns Time by its original noun, never an invented Activity predicate. */
type F=SelectedAddress&{state:"measured"|"unmeasured";before:boolean;after:boolean;qualified:boolean;negative:NegativeLicense;temporal:boolean;activity:"external-member"|"postposed-action"|"filled";changed:boolean};
const layout={...selectedAddressLayout,state:oneOf("measured","unmeasured"),before:flag,after:flag,qualified:flag,negative:negativeLicense,temporal:flag,activity:oneOf("external-member","postposed-action","filled"),changed:flag};
type Original={member:CompositionMember;owner:AdviceFrame|AdviceArgument;activity?:LocalNominal;time?:TimeValue};
export const heldPrescription=boundedPort<F,Original>("time.exterior-prescription",layout);
const open=boundedPort<F&{singularImmediate:boolean},Original>("action.exterior-owner",{...layout,singularImmediate:flag});
export function exteriorReading(x:Original):CompositionMember{
 let member=x.member,owner=x.owner;
 if(x.activity){const exposed=member.exteriorAction!,a=bindActivity(exposed.action,x.activity);member=exposed.publish(a);owner=a.frame;}
 return x.time?realizeOwnedTime(member,x.time,owner,"administration"):member;
}
const transport=(f:typeof fromLeft)=>({...copySelectedAddress(f),state:f("state"),before:f("before"),after:f("after"),qualified:f("qualified"),negative:f("negative"),temporal:f("temporal"),activity:f("activity"),changed:f("changed")});
const noTime=is(slot(open,"temporal"),false),changed=is(slot(open,"changed"),true);
export function externalPrescriptionTime(measuredOutput:Port<MeasuredFrontier,CompositionMember>){return [
 deriveUnary({id:"time.expose-selected-amount",input:measuredMemberPort,out:heldPrescription,requires:[isOneOf(slot(measuredMemberPort,"timeAuthority"),"external-member","postposed-action")],
  assign:{...copySelectedAddress(fromLeft),state:literal("measured"),before:fromLeft("before"),after:fromLeft("after"),qualified:fromLeft("qualified"),negative:fromLeft("negative"),activity:fromLeft("timeAuthority"),temporal:literal(false),changed:literal(false)},selectedInputs:"left",realize:(_f,m)=>({member:m.value,owner:occurrenceSource(m.value.administration!)})}),
 deriveUnary({id:"action.open-exterior-owner",input:heldPrescription,out:open,assign:{...transport(fromLeft),singularImmediate:literal(false)},selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"time.positive-holder-postposed",left:open,right:postposedTime,out:open,
  leftRequires:[noTime,is(slot(open,"after"),true)],assign:{...transport(fromLeft),singularImmediate:fromRight("singularImmediate"),temporal:literal(true),changed:literal(true)},selectedInputs:"both",realize:(_f,m,t)=>({...m.value,time:t.value})}),
 // A fronted operand cannot jump across the original material/preparation to
 // attach to the later consumer. The prepared predicate is only a right edge.
 deriveBinary({id:"time.positive-holder-fronted",left:preposedTime,right:heldPrescription,out:open,
  rightRequires:[is(slot(heldPrescription,"activity"),"external-member"),is(slot(heldPrescription,"before"),true)],assign:{...transport(fromRight),singularImmediate:fromLeft("singularImmediate"),temporal:literal(true),changed:literal(true)},selectedInputs:"both",realize:(_f,t,m)=>({...m.value,time:t.value})}),
 deriveBinary({id:"action.exterior-local-activity",left:open,right:activityArgument,out:open,
  leftRequires:[is(slot(open,"activity"),"postposed-action"),is(slot(open,"after"),true)],assign:{...transport(fromLeft),singularImmediate:fromLeft("singularImmediate"),activity:literal("filled"),changed:literal(true)},selectedInputs:"both",realize:(_f,h,n)=>({...h.value,activity:n.value})}),
 deriveUnary({id:"time.timed-selected-amount",input:open,out:measuredOutput,requires:[changed,is(slot(open,"state"),"measured")],
  assign:{...copySelectedAddress(fromLeft),singularImmediate:fromLeft("singularImmediate"),kind:literal("measured"),timeAuthority:literal("external-member"),before:fromLeft("before"),after:fromLeft("after"),qualified:fromLeft("qualified"),negative:fromLeft("negative")},selectedInputs:"left",realize:(_f,m)=>exteriorReading(m.value)}),
 deriveUnary({id:"time.timed-unmeasured-treatment",input:open,out:unmeasuredTreatment,requires:[changed,is(slot(open,"state"),"unmeasured")],assign:{},selectedInputs:"left",realize:(_f,m)=>exteriorReading(m.value)})
];}
