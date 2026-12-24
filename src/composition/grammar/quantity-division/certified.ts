import {qualifiedAction} from "../action/slot-projection";
import {compact,periodTotalGrammar} from "./period-total";
import {boundedPort,deriveBinary,deriveUnary,fromLeft,slot,literal} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {divisor,divisorGrammar} from "./cardinality";
import {occurrenceSource,type CompositionMember} from "../../domain";
import {copySelectedAddress,completedOrdinaryAmount,actionSlots,openActionSlots,measuredMemberPort,quantifiedNominal} from "../action/certified-ports";
import {publishActionMember} from "../action/member";
import {periodPort} from "../temporal/certified";
import type {TimeValue} from "../temporal/values";
import {realizeOwnedTime} from "../temporal/owned-time";
import {publishMember} from "../program/completion";
import {apportion,dividedAmount} from "./partition";
import {forwardSlots} from "../action/slot-projection";
import {selectedUnion} from "../temporal/intersection";
import {timeSlots} from "../temporal/values";
import type {ClinicalAction} from "../action/terms";
import {dimension,type Division,type PeriodDose} from "./numeric-values";
import type {FhirPeriodUnit} from "../../../types";

type Empty=Record<never,never>;
interface Distribution{readonly period:TimeValue;readonly divisor:Division}
const modifier=boundedPort<Empty,Distribution>("quantity.distribution-period",{});
const done=boundedPort<Empty,CompositionMember>("quantity.allocated-member",{});
function finish(m:CompositionMember,d:Division,t?:TimeValue){
  const a=m.administration!,old=a.quantity, prior=(old as PeriodDose).periodTotal;
  const weighted=old.unit!.endsWith("/kg"),unit=weighted?old.unit!.slice(0,-3):old.unit!;
  const n=prior?.numerator??(old.range?{range:old.range,unit,dimension:dimension(unit)}:{value:old.value!,unit,dimension:dimension(unit)});
  if(t){
    const timed=realizeOwnedTime(m,t,occurrenceSource(a),"administration");
    return apportion(timed,d,old,a,prior,timed.synsem.head.schedule,n);
  }
  const den=prior?.denominators.find(x=>x.dimension==="time");
  return apportion(m,d,old,a,prior,den?{period:den.value,periodUnit:den.unit as FhirPeriodUnit}:undefined,n);
}
function allocateOriginal(a:ClinicalAction,d:Division):ClinicalAction{
  const old=a.amount as PeriodDose,prior=old.periodTotal!,den=prior.denominators.find(x=>x.dimension==="time")!;
  const quantity=dividedAmount(old,prior,d.count!),schedule={frequency:d.count!,period:den.value,periodUnit:den.unit as FhirPeriodUnit};
  const t:TimeValue={schedule,slots:timeSlots(schedule),range:d.source.range,origins:[d.source.first,d.source.last]};
  return {...a,amount:quantity,standingTime:a.standingTime?selectedUnion(a.standingTime,t):t};
}
export const certifiedDivisionGrammar:GrammarFamily={
 lexicalPorts:[...divisorGrammar.lexicalPorts,...periodTotalGrammar.lexicalPorts],
 phraseRules:[...divisorGrammar.phraseRules,...periodTotalGrammar.phraseRules,
   // The same original action's Amount discharge accepts either kind of noun.
   ...([false,true] as const).map(weighted=>deriveUnary({id:weighted?"quantity.weight-adjusted-total-as-nominal":"quantity.period-total-as-nominal",input:compact,out:quantifiedNominal,
     requires:[weighted?is(slot(compact,"dimension"),"weight-adjusted-active"):isOneOf(slot(compact,"dimension"),"mass","volume","biologic-activity","administration-unit")],
     assign:{physical:literal("measure"),formUnit:literal(null),ocularPermit:literal(false),quantity:literal(true),basis:literal(weighted?"unallocatedTotal":"periodTotal"),runtime:literal(false)},
     selectedInputs:"left",realize:(_f,a)=>a.value})),
   deriveBinary({id:"quantity.period-before-divisor",left:periodPort,right:divisor,out:modifier,
     leftRequires:[is(slot(periodPort,"precision"),"point")],assign:{},selectedInputs:"both",realize:(_f,t,d)=>({period:t.value,divisor:d.value})}),
   deriveBinary({id:"quantity.period-after-divisor",left:divisor,right:periodPort,out:modifier,
     rightRequires:[is(slot(periodPort,"precision"),"point")],assign:{},selectedInputs:"both",realize:(_f,d,t)=>({period:t.value,divisor:d.value})}),
   // One arithmetic and ownership relation, irrespective of the two surface orders.
   deriveBinary({id:"quantity.period-divides-amount",left:measuredMemberPort,right:modifier,out:done,
     leftRequires:[is(slot(measuredMemberPort,"basis"),"ordinary")],
     assign:{},selectedInputs:"both",realize:(_f,m,x)=>finish(m.value,x.value.divisor,x.value.period)}),
   // The counter is on the compact period noun's own clinical head; source-only
   // totals are deliberately not an executable member of the public course.
   ...(["periodTotal","unallocatedTotal"] as const).map(basis=>deriveBinary({id:basis==="periodTotal"?"quantity.compact-total-divisor":"quantity.compact-total-divisor/weight",left:actionSlots,right:divisor,out:openActionSlots,
     leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),basis),is(slot(actionSlots,"cadence"),false)],
     rightRequires:[is(slot(divisor,"precision"),"point")],assign:{...forwardSlots(),basis:literal("allocated"),cadence:literal(true),selectedTime:literal(true),temporalFringe:literal(true)},
     selectedInputs:"both",realize:(_f,a,d)=>allocateOriginal(a.value,d.value)})),
   // The selected count without a period stays on its own measured Action.
   // Neither the unpartitioned amount nor this count defines a visit.
   deriveBinary({id:"quantity.undated-divisor",left:actionSlots,right:divisor,out:done,
     leftRequires:[...completedOrdinaryAmount,is(slot(actionSlots,"selectedTime"),false),is(slot(actionSlots,"selectedIndication"),false),is(slot(actionSlots,"selectedGuard"),false)],
     assign:{},selectedInputs:"both",realize:(_f,a,d)=>finish(publishActionMember(a.value),d.value)}),
   deriveBinary({id:"quantity.unresolved-total-divisor",left:actionSlots,right:divisor,out:done,rightRequires:[is(slot(divisor,"precision"),"range")],
     leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),true),isOneOf(slot(actionSlots,"basis"),"periodTotal","unallocatedTotal")],
     assign:{},selectedInputs:"both",realize:(_f,a,d)=>finish(publishActionMember(a.value),d.value)}),
   // A plain scalar per calendar interval supplies one visit at that interval,
   // not a pump flow and not a second division of an already allocated dose.
   deriveUnary({id:"quantity.one-per-original-period",input:actionSlots,out:measuredMemberPort,
     requires:[is(slot(actionSlots,"use"),"medication"),isOneOf(slot(actionSlots,"durationValence"),"none","contact"),is(slot(actionSlots,"basis"),"periodTotal"),is(slot(actionSlots,"selectedTime"),false)],
     assign:{...copySelectedAddress(fromLeft),basis:literal("allocated"),singularImmediate:literal(false),kind:literal("measured"),qualified:qualifiedAction,timeAuthority:literal("open-action"),before:literal(true),after:literal(true),negative:fromLeft("negative")},
     selectedInputs:"left",realize:(_f,h)=>{const a=h.value,d=a.amount as PeriodDose,t=d.periodTotal!,n=t.numerator,den=t.denominators.find(x=>x.dimension==="time")!,source=a.selectedQuantity!.source;
       const schedule={frequency:1,period:den.value,periodUnit:den.unit as FhirPeriodUnit};
       const amount:PeriodDose={...d,divisionInstruction:undefined,periodTotal:undefined,...("value" in n?{value:n.value}:{range:n.range})};
       return publishActionMember({...a,amount,standingTime:{schedule,slots:timeSlots(schedule),range:source.range,origins:[source.first,source.last]}});
     }}),
   // Unallocated weight-based totals, or a gross total with separately stated
   // positions, cannot be substituted for a single dose/flow or inherited.
   ...([false,true] as const).map(weighted=>deriveUnary({id:weighted?"quantity.unallocated-weight-total":"quantity.unallocated-positioned-total",input:actionSlots,out:done,
     requires:[is(slot(actionSlots,"use"),"medication"),isOneOf(slot(actionSlots,"durationValence"),"none","contact"),is(slot(actionSlots,"basis"),weighted?"unallocatedTotal":"periodTotal"),...(weighted?[]:[is(slot(actionSlots,"selectedTime"),true)])],
     assign:{},selectedInputs:"left",realize:(_f,h)=>{const a=h.value,d=a.amount as PeriodDose,t=d.periodTotal!;
       const m=publishActionMember({...a,amount:{...d,divisionInstruction:undefined,clinicalQuantity:t.requiresPatientWeight?{...t,reviewReason:"incomplete-weight-based-dose"}:t}});
       return {...m,administration:undefined,temporalBoundary:undefined};}})),
   publishMember(done)
 ]};
