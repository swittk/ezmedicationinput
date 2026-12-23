import type {GrammarFamily} from "../../family";
import {divisionPorts,divisionReceipts} from "./lexicon";
import {binary,port,unary,field,is} from "../../kernel";
import {memberPort,keyParts,type CompositionMember} from "../../domain";
import type {HpsgClinicalQuantityFeature as Clinical,HpsgDoseFeature as Dose,HpsgScheduleFeature as Schedule} from "../../../hpsg/signature";
import {FhirPeriodUnit as Period} from "../../../types";
import {nominalPort} from "../action/terms";
import {timePort,bindTime} from "../temporal/productions";
import {timeSlots,TimeSlot} from "../temporal/values";
import {divisionPort,dimensionalPort,dimension,type Division,type PeriodDose} from "./lexicon";
export {divisionPorts,divisionReceipts} from "./lexicon";
interface Partition {readonly m:CompositionMember;readonly d:Division}
const pending=port<Partition>("quantity.division-selection",p=>[...keyParts(p.m.key),p.d.source.first,p.d.source.last]);
const eligible=field(memberPort,"division.actual-positive-dose",m=>{
  const admin=m.administration,owner=admin?.owner,dose=admin?.quantity;
  return !!owner&&!!dose&&owner===m.temporalBoundary?.after&&dose===m.synsem.head.dose&&
    dose.actionBinding?.frame===owner&&owner.args.indexOf(dose.actionBinding.argument)>=0&&!dose.actionBinding.preparation&&
    !owner.polarity&&!owner.modality&&dose.attachmentClass!=="procedure"&&!!dose.unit&&
    !dose.divisionCount&&!dose.clinicalQuantity?.dividedDoseCount&&
    (!dose.clinicalQuantity||dose.clinicalQuantity.representation==="dose")&&!dose.allocation;
});
function partition({m,d}:Partition):CompositionMember|undefined{
  const a=m.administration!,old=a.quantity,owner=a.owner,head=m.synsem.head;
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
  const count=d.count, instruction={text:d.source.text,attachment:"administration" as const,
    evidence:[{rule:"quantity.division",lexicalCategory:"instruction" as const,spans:[{...d.source.range,text:d.source.text}]}]};
  const newRange={start:m.sourceRange.start,end:Math.max(m.sourceRange.end,d.source.range.end)};
  const k=[...keyParts(m.key),d.source.first,d.source.last];
  const end=(dose:Dose,time:Schedule|undefined,exposed:boolean):CompositionMember=>{
    const selected=m.selectedAction?{...m.selectedAction,amount:dose}:undefined;
    const others=old.divisionInstruction?m.synsem.valence.instructions?.filter(i=>i!==old.divisionInstruction):m.synsem.valence.instructions;
    const instructions=exposed?others:[...others??[],instruction];
    return {...m,key:k,selectedAction:selected,sourceRange:newRange,
      administration:exposed?{owner,quantity:dose}:undefined,temporalBoundary:exposed?m.temporalBoundary:undefined,
      synsem:{...m.synsem,head:{...head,dose,schedule:time},valence:{...m.synsem.valence,
        instructions}}};
  };
  if(!period||!periodUnit) {
    // The original unqualified amount remains editable but is not a new timed order.
    return end({...old,divisionCount:count,divisionInstruction:instruction},undefined,false);
  }
  const denominators=prior?.denominators.filter(t=>t.dimension!=="time")??(weighted?[{value:1,unit:"kg",dimension:"patient-mass" as const}]:[]);
  const clinical:Clinical={representation:"dose",status:count===undefined?"incomplete":"resolved",numerator,denominators:[
    ...denominators,{value:period,unit:periodUnit,dimension:"time"}],dailyTotal:true,...(weighted?{requiresPatientWeight:true}:{})};
  if(count===undefined) {
    // The source total still belongs to its original Action argument. It is
    // neither a single administration nor a continuous infusion rate.
    const range={start:old.actionBinding!.argument.span?.start??newRange.start,end:newRange.end};
    const text = d.source.input.slice(range.start,range.end);
    instruction.text=text;
    instruction.evidence[0].spans=[{...range,text}];
    return end({...old,value:undefined,range:undefined,unit:undefined,clinicalQuantity:undefined,
      divisionInstruction:instruction},undefined,false);
  }
  const range="range" in numerator?{low:numerator.range.low===undefined?undefined:numerator.range.low/count,
    high:numerator.range.high===undefined?undefined:numerator.range.high/count}:undefined;
  const value="value" in numerator?numerator.value/count:undefined;
  clinical.dividedDoseCount=count;
  if(value!==undefined)clinical.projectedDose={value,unit,...(old.comparator?{comparator:old.comparator}:{})};
  const dose:PeriodDose={...old,value,range,periodTotal:undefined,divisionCount:count,divisionInstruction:undefined,clinicalQuantity:clinical};
  return end(dose,{...schedule,frequency:count,timingCode:undefined},true);
}
export const divisionRules=[
  unary({id:"quantity.dimensional-amount",input:dimensionalPort,out:nominalPort,apply:n=>n.value}),
  binary({id:"quantity.original-divisor",left:memberPort,right:divisionPort,out:pending,leftRequires:[is(eligible,true)],
    apply:({value:m},{value:d}):Partition=>({m,d})}),
  unary({id:"quantity.divide-original-total",input:pending,out:memberPort,apply:p=>partition(p.value)}),
  binary({id:"quantity.following-period",left:pending,right:timePort,out:memberPort,
    apply:({value:p},{value:t})=>{if(!(t.slots&TimeSlot.Cadence)||p.m.synsem.head.schedule && timeSlots(p.m.synsem.head.schedule)&TimeSlot.Cadence)return;
      const m=bindTime(p.m,t,"after");return m?partition({m,d:p.d}):undefined;}})
];

export const divisionGrammar:GrammarFamily={lexicalPorts:divisionPorts,lexicalReceipts:divisionReceipts,phraseRules:divisionRules};
