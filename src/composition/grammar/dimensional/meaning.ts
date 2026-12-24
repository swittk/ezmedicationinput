import {AdviceArgumentRole} from "../../../types";
import {clinicalMassTerm} from "../../../hpsg/quantity-lexicon";
import type {HpsgClinicalQuantityFeature as Clinical} from "../../../hpsg/signature";
import type {ClinicalAction,LocalNominal} from "../action/terms";
import {timeSlots,type TimeValue} from "../temporal/values";
type Fluid={readonly drug:LocalNominal;readonly volume?:LocalNominal};
/** A flow contains a typed physical numerator + elapsed denominator, never a
 * per-visit quantity. Patient weight remains an independent denominator. */
export function runtimeOf(a:ClinicalAction,time:TimeValue):ClinicalAction{
 if(!a.selectedQuantity)return {...a,pendingRuntime:time};
 const m=time.magnitude,unit=m?.unit??time.schedule.durationUnit!,v=m?.value??time.schedule.duration!,
   schedule={administrationDuration:v,administrationDurationUnit:unit},range=time.range,
   original=m?.source??time.lexicalSource!,q=a.selectedQuantity!,volume=q.infusionVehicle??(q.volumeMeasure?q:undefined);
 const ex=q.dose?.clinicalQuantity;
 const clinical=ex?.representation==="rate-quantity"?{...ex,administrationDuration:{value:v,unit}}:infusate({drug:q,volume},{...time,magnitude:{value:v,unit,source:original}});
 const occurrenceTime:TimeValue={range,slots:timeSlots(schedule),schedule,origins:time.origins,daughters:[{sourceRange:range,value:schedule,
  argument:{role:AdviceArgumentRole.Duration,span:range,text:original.input.slice(range.start,range.end),quantity:{value:v,unit}}}]};
 return {...a,pendingRuntime:undefined,amount:{...a.amount!,clinicalQuantity:clinical},occurrenceTime};
}
/** A mass in a carrier is not a single scalar fluid dose. The original active
 * Amount remains the head. Only the carrier supplies a rate numerator and only
 * the separately governed occurrence duration supplies its denominator. */
function infusate({drug,volume}:Fluid,elapsed:TimeValue):Clinical{
 const d=drug.dose!,v=volume?.dose;
 const active=doseUnit(d.unit!),carrier=v?{value:v.value!,unit:v.unit!,...(v.comparator?{comparator:v.comparator}:{})}:undefined;
 const denominator={value:elapsed.magnitude!.value,unit:elapsed.magnitude!.unit,dimension:"time" as const};
 const weighted=!carrier&&active.endsWith("/kg"),activeUnit=weighted?active.slice(0,-3):active;
 const bodyMass={dimension:"patient-mass" as const,value:1,unit:"kg"};
 const clinical:Clinical={status:"resolved",representation:carrier?"dose-with-rate-ratio":"dose",
   numerator:carrier?{...carrier,dimension:"volume"}:d.range?{range:d.range,unit:activeUnit,dimension:clinicalMassTerm(1,activeUnit)?.dimension??"mass"}:{value:d.value!,unit:activeUnit,dimension:clinicalMassTerm(1,activeUnit)?.dimension??"mass"},denominators:carrier?[denominator]:weighted?[bodyMass]:[],...(weighted?{requiresPatientWeight:true as const}:{}),
   ...(d.range?{}:{projectedDose:{value:d.value!,unit:active,...(d.comparator?{comparator:d.comparator}:{})}}),
   ...(carrier&&drug!==volume?{rateNumerator:carrier}:{}),administrationDuration:{value:denominator.value,unit:denominator.unit}};
 return clinical;
}

export const doseUnit=(u:string)=>clinicalMassTerm(1,u)?.unit??u;
