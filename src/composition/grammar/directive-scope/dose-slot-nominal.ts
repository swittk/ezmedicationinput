import {nominalDeterminer,determinedObject} from "../nominal/determiner";
import {DOSE_TARGET_DAYPART_CLOCK_RANGES,DOSE_TARGET_EVENT_MEMBERS} from "../../../timing-period";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,lexRead,lexicalVocabulary,slot,tokenText} from "../../bounded";
import {is} from "../../kernel";
import {DOSE_TARGET_SLOT_HEADS} from "../../../hpsg/lexical-classes";
import {argumentFromConceptDefinition,getMedicationInstructionConcept} from "../../../instruction-concept-terminology";
import {medicationDoseSlotNominalLabels} from "../../../locale-realization";
import {type EventTiming} from "../../../types";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {medicationNominal} from "../action/nominal-theme";
import type {LocalNominal,Source} from "../action/terms";
import {originalDaypart} from "../temporal/events";
import type {TimeValue} from "../temporal/values";

/** A daypart inside a dose noun identifies a visit; it does not schedule
 * a second administration. A bare slot classifier (also a meal word) is
 * licensed here only with the original qualifying position. */
const heads=lexicalVocabulary<string,Token>([...DOSE_TARGET_SLOT_HEADS],s=>lexVocabulary(s).map(t=>t.lower),tokenText<Token>("lower"));
export const slotClassifier=boundedPort<{},Source>("nominal.original-dose-slot-classifier",{},declaredLexical(heads,{},lexRead("source"),{source:"occurrence"}));
const slotHead=boundedPort<{},LocalNominal>("nominal.dose-slot-head",{});
export interface PositionedDose {readonly nominal:LocalNominal;readonly when:EventTiming}
const bareDosePosition=boundedPort<{},PositionedDose>("nominal.undetermined-dose-position",{});
export const positionedDose=boundedPort<{},PositionedDose>("nominal.identified-dose-position",{});
const dose=getMedicationInstructionConcept("medication-dose")!;
function qualified(n:LocalNominal,t:TimeValue,front:boolean):PositionedDose {
 const when=t.schedule.when![0],s=t.lexicalSource!,a=front?s:n.source,b=front?n.source:s;
 const range={start:a.range.start,end:b.range.end},text=a.input.slice(range.start,range.end);
 const source={...n.source,first:a.first,last:b.last,range,text},labels=medicationDoseSlotNominalLabels(when);
 const arg={...n.argument,text,normalized:labels?.en??text,span:range,i18n:labels,
  components:[{role:"qualifier" as const,text:s.text,coding:t.daughters?.[0].argument.coding}]};
 return {nominal:{...n,source,argument:arg},when};
}
/** A broad lexical daypart names a registered family of already scheduled
 * events or clocks. The range is a selector, never a scheduled clock. */
export function originalDosePosition(when:EventTiming){
 const r=DOSE_TARGET_DAYPART_CLOCK_RANGES.get(when);
 return {when:[...(DOSE_TARGET_EVENT_MEMBERS.get(when)??[when])],...(r?{clockRanges:[{...r}]}:{})};
}
export const doseSlotNominalRules=[
 deriveUnary({id:"nominal.dose-receives-position",input:medicationNominal,out:slotHead,requires:[is(slot(medicationNominal,"concept"),"medication-dose")],
   assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"nominal.classifier-requires-position",input:slotClassifier,out:slotHead,assign:{},selectedInputs:"left",
   realize:(_f,n)=>({source:n.value,argument:{...argumentFromConceptDefinition(dose,n.value.text),span:n.value.range}})}),
 deriveBinary({id:"nominal.dose-position-before-head",left:originalDaypart,right:slotHead,out:bareDosePosition,assign:{},selectedInputs:"both",realize:(_f,t,n)=>qualified(n.value,t.value,true)}),
 deriveBinary({id:"nominal.dose-position-after-head",left:slotHead,right:originalDaypart,out:bareDosePosition,assign:{},selectedInputs:"both",realize:(_f,n,t)=>qualified(n.value,t.value,false)}),
 deriveUnary({id:"nominal.dose-position",input:bareDosePosition,out:positionedDose,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"nominal.determined-dose-position",left:nominalDeterminer,right:bareDosePosition,out:positionedDose,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{},selectedInputs:"both",
  realize:(_f,d,n)=>({...n.value,nominal:determinedObject(d.value,n.value.nominal)})})
];
