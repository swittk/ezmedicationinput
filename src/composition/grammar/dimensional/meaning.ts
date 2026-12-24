import {AdviceArgumentRole} from "../../../types";
import {clinicalQuantityDimension} from "../../../utils/units";
import {clinicalMassTerm} from "../../../hpsg/quantity-lexicon";
import type {HpsgClinicalQuantityFeature as Clinical} from "../../../hpsg/signature";
import type {ClinicalAction,LocalNominal} from "../action/terms";
import {timeSlots,type TimeValue} from "../temporal/values";
type Fluid={readonly drug:LocalNominal;readonly volume?:LocalNominal};
/** A flow contains a typed physical numerator + elapsed denominator, never a
 * per-visit quantity. Patient weight remains an independent denominator. */
export function runtimeOf(a:ClinicalAction,time:TimeValue):ClinicalAction{
 if(!a.selectedQuantity)return {...a,pendingRuntime:time};
 const m=time.magnitude,unit=m?.unit??time.schedule.durationUnit!,low=m?.value??time.schedule.duration!,
   high=m?.high??time.schedule.durationMax,point=high===undefined?{value:low,unit}:undefined,
   ranged=high===undefined?undefined:{low:{value:low,unit},high:{value:high,unit}},
   schedule={administrationDuration:low,administrationDurationUnit:unit,...(ranged?{administrationDurationMax:high,administrationDurationRange:ranged}:{})},
   range=time.range,original=m?.source??time.lexicalSource!,q=a.selectedQuantity!,volume=q.infusionVehicle??(q.volumeMeasure?q:undefined);
 const ex=q.dose?.clinicalQuantity;
 const clinical=ex?.representation==="rate-quantity"?{...ex,administrationDuration:point}:infusate({drug:q,volume},point);
 const occurrenceTime:TimeValue={range,slots:timeSlots(schedule),schedule,origins:time.origins,daughters:[{sourceRange:range,value:schedule,
  argument:{role:AdviceArgumentRole.Duration,span:range,text:original.input.slice(range.start,range.end),quantity:point??{range:{low,high},unit}}}]};
 return {...a,pendingRuntime:undefined,amount:{...a.amount!,clinicalQuantity:clinical},occurrenceTime};
}
/** A carrier and a point occurrence runtime imply a ratio. A ranged runtime
 * remains on the occurrence, never as a point rate or a prescribed duration
 * of treatment. An explicitly named source vehicle still survives. */
export function infusate({drug,volume}:Fluid,point:Clinical["administrationDuration"]):Clinical{
 const d=drug.dose!,v=volume?.dose;
 const active=doseUnit(d.unit!),carrier=v?{value:v.value!,unit:v.unit!,...(v.comparator?{comparator:v.comparator}:{})}:undefined;
 const carrierRate=carrier&&point?carrier:undefined;
 const weighted=!carrierRate&&active.endsWith("/kg"),activeUnit=weighted?active.slice(0,-3):active;
 const bodyMass={dimension:"patient-mass" as const,value:1,unit:"kg"};
 const clinical:Clinical={status:"resolved",representation:carrierRate?"dose-with-rate-ratio":"dose",
   numerator:carrierRate?{...carrierRate,dimension:"volume"}:d.range?{range:d.range,unit:activeUnit,dimension:clinicalQuantityDimension(activeUnit)}:{value:d.value!,unit:activeUnit,dimension:clinicalQuantityDimension(activeUnit)},
   denominators:carrierRate&&point?[{...point,dimension:"time"}]:weighted?[bodyMass]:[],...(weighted?{requiresPatientWeight:true as const}:{}),
   ...(d.range?{}:{projectedDose:{value:d.value!,unit:active,...(d.comparator?{comparator:d.comparator}:{})}}),
   ...(carrier&&drug!==volume?carrierRate?{rateNumerator:carrier}:{carrierVolume:carrier}:{}),...(point?{administrationDuration:point}:{})};
 return clinical;
}

export const doseUnit=(u:string)=>clinicalMassTerm(1,u)?.unit??u;
