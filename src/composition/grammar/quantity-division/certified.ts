import {compact,periodTotalGrammar} from "./period-total";
import {boundedPort,deriveBinary,deriveUnary,slot,literal} from "../../bounded";
import {is} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {divisor,divisorGrammar} from "./cardinality";
import {occurrenceSource,type CompositionMember} from "../../domain";
import {actionSlots,measuredMemberPort,quantifiedNominal} from "../action/certified-ports";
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
  const den=prior!.denominators.find(x=>x.dimension==="time")!;
  return apportion(m,d,old,a,prior,{period:den.value,periodUnit:den.unit as FhirPeriodUnit},n);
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
   deriveUnary({id:"quantity.period-total-as-nominal",input:compact,out:quantifiedNominal,assign:{formUnit:literal(null),ocularPermit:literal(false),quantity:literal(true),basis:literal("periodTotal"),runtime:literal(false)},selectedInputs:"left",realize:(_f,a)=>a.value}),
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
   deriveBinary({id:"quantity.compact-total-divisor",left:actionSlots,right:divisor,out:actionSlots,
     leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"periodTotal"),is(slot(actionSlots,"cadence"),false)],
     rightRequires:[is(slot(divisor,"precision"),"point")],assign:{...forwardSlots(),basis:literal("allocated"),cadence:literal(true),selectedTime:literal(true),temporalFringe:literal(true)},
     selectedInputs:"both",realize:(_f,a,d)=>allocateOriginal(a.value,d.value)}),
   deriveBinary({id:"quantity.unresolved-total-divisor",left:actionSlots,right:divisor,out:done,rightRequires:[is(slot(divisor,"precision"),"range")],
     leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"periodTotal")],
     assign:{},selectedInputs:"both",realize:(_f,a,d)=>finish(publishActionMember(a.value),d.value)}),
   publishMember(done)
 ]};
