import {keyParts,type MeasuredOccurrence,type CompositionMember} from "../../domain";
import type {HpsgClinicalQuantityFeature as Clinical,HpsgDoseFeature as Dose,HpsgScheduleFeature as Schedule} from "../../../hpsg/signature";
import {type CanonicalUnresolvedPartition,FhirPeriodUnit as Period} from "../../../types";
import {dimension,type Division,type PeriodDose} from "./numeric-values";
export interface Partition {readonly m:CompositionMember;readonly d:Division}
export function partition({m,d}:Partition):CompositionMember|undefined{
  const a=m.administration!,old=a.quantity,head=m.synsem.head;
  // The original selected nominal's period-total reading is not itself an
  // infusion or a per-administration amount. Only its own divisor consumes it.
  const prior=(old as PeriodDose).periodTotal??old.clinicalQuantity;
  let schedule=head.schedule;
  const den=prior?.denominators.find(t=>t.dimension==="time");
  if(den){
    if(schedule?.period!==undefined&&(schedule.period!==den.value||schedule.periodUnit!==den.unit))return;
    schedule={...schedule,period:den.value,periodUnit:den.unit as Period};
  }
  const period=schedule?.period,periodUnit=schedule?.periodUnit;
  if(schedule&&((schedule.frequency??1)!==1 || schedule.frequencyMax!==undefined || schedule.periodMax!==undefined || schedule.timeOfDay?.length || schedule.when?.length))return;
  const unit=old.unit!,weighted=unit.endsWith("/kg"),base=weighted?unit.slice(0,-3):unit;
  const numerator=prior?.numerator??(old.range?{range:old.range,unit:base,dimension:dimension(base)}:
    old.value!==undefined?{value:old.value,unit:base,dimension:dimension(base)}:undefined);
  if(!numerator)return;
  return apportion(m,d,old,a,prior,schedule,numerator);
}
/** Arithmetic depends only on the selected original noun, admitted divisor and
 * period. The original clinical owner is passed by identity, never rediscovered. */
export function apportion(m:CompositionMember,d:Division,old:Dose,occurrence:MeasuredOccurrence,
    prior:Clinical|undefined,schedule:Schedule|undefined,numerator:Clinical["numerator"]):CompositionMember {
  const head=m.synsem.head,period=schedule?.period,periodUnit=schedule?.periodUnit,unit=old.unit!,weighted=unit.endsWith("/kg");
  const count=d.count, instruction={text:d.source.text,attachment:"administration" as const,
    ...(count!==undefined&&(!period||!periodUnit)?{undatedPartitionCount:count}:{}),
    ...(d.uncertain?{unresolvedPartition:{
      counts:d.uncertain,gross:{...("value" in numerator?{value:numerator.value}:{range:numerator.range}),unit,comparator:old.comparator},
      ...(period&&periodUnit?{interval:{period,periodUnit}}:{})
    } satisfies CanonicalUnresolvedPartition}:{}),
    evidence:[{rule:"quantity.division",lexicalCategory:"instruction" as const,spans:[{...d.source.range,text:d.source.text}]}]};
  const newRange={start:m.sourceRange.start,end:Math.max(m.sourceRange.end,d.source.range.end)};
  const k=[...keyParts(m.key),d.source.first,d.source.last];
  const end=(dose:Dose,time:Schedule|undefined,exposed:boolean):CompositionMember=>{
    const selected=m.selectedAction?{...m.selectedAction,amount:dose}:undefined;
    const others=old.divisionInstruction?m.synsem.valence.instructions?.filter(i=>i!==old.divisionInstruction):m.synsem.valence.instructions;
    const instructions=exposed?others:[...others??[],instruction];
    return {...m,key:k,selectedAction:selected,sourceRange:newRange,
      administration:exposed?{...occurrence,quantity:dose}:undefined,temporalBoundary:exposed?m.temporalBoundary:undefined,
      synsem:{...m.synsem,head:{...head,dose,schedule:time},valence:{...m.synsem.valence,
        instructions}}};
  };
  const denominators=prior?.denominators.filter(t=>t.dimension!=="time")??(weighted?[{value:1,unit:"kg",dimension:"patient-mass" as const}]:[]);
  const clinical:Clinical={representation:"dose",status:count===undefined?"incomplete":"resolved",numerator,denominators,
    ...(period&&periodUnit?{dailyTotal:true,denominators:[...denominators,{value:period,unit:periodUnit,dimension:"time" as const}]}:{}),
    ...(weighted?{requiresPatientWeight:true}:{})};
  if(count===undefined) {
    // The source total still belongs to its original Action argument. It is
    // neither a single administration nor a continuous infusion rate.
    const range={start:old.actionBinding?.argument.span?.start??occurrence.nominal?.span?.start??newRange.start,end:newRange.end};
    const text = d.source.input.slice(range.start,range.end);
    instruction.text=text;
    instruction.evidence[0].spans=[{...range,text}];
    return end({...old,value:undefined,range:undefined,unit:undefined,clinicalQuantity:undefined,
      divisionInstruction:instruction},undefined,false);
  }
  const part=dividedAmount(old,clinical,count);
  if(!period||!periodUnit) {
    // The arithmetic doesn't need a calendar denominator; a visit does.
    return end({...part,divisionInstruction:instruction},undefined,false);
  }
  return end(part,{...schedule,frequency:count,timingCode:undefined},true);
}

/** Arithmetic is shared independently of the original word order. */
export function dividedAmount(old:Dose,source:Clinical,count:number):PeriodDose {
  const numerator=source.numerator,unit=old.unit!,clinical={...source,representation:"dose" as const,status:"resolved" as const};
  const range="range" in numerator?{low:numerator.range.low===undefined?undefined:numerator.range.low/count,
    high:numerator.range.high===undefined?undefined:numerator.range.high/count}:undefined;
  const value="value" in numerator?numerator.value/count:undefined;
  clinical.dividedDoseCount=count;
  if(value!==undefined)clinical.projectedDose={value,unit,...(old.comparator?{comparator:old.comparator}:{})};
  const dose:PeriodDose={...old,value,range,periodTotal:undefined,divisionCount:count,divisionInstruction:undefined,clinicalQuantity:clinical};
  return dose;
}
