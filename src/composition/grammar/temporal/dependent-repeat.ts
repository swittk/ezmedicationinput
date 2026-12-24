import {publishActionMember} from "../action/member";
import {connectivePort} from "../program/markers";
import {completedIndication} from "../indication";
import {localIndicationArgument,type Indication} from "../indication/meaning";
import {possibility,qualifiedHead,type ModalOperator} from "../directive-scope/possibility";
import {fixedIntervalMinutes} from "../../../timing-period";
import {guardPort} from "../directive-scope/condition";
import {selectedInstructionCondition} from "../directive-scope/publication";
import type {TextRange} from "../../../types";
import type {HpsgInstructionConditionDaughter,HpsgDoseFeature} from "../../../hpsg/signature";
import {occurrenceRange,occurrenceSource} from "../../domain";
import type {GrammarFamily} from "../../family";
import {boundedPort,deriveUnary,deriveBinary,disjointUnion,literal,oneOf,fromLeft,fromRight,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import {occurrenceCountLabels} from "../../../locale-realization";
import {cadenceTimeArgument} from "../../../hpsg/cadence-argument";
import {AdviceArgumentRole,AdviceRelation} from "../../../types";
import type {Transition} from "./phase-reference";
import type {CompositionMember} from "../../domain";
import {forwardSlots,freshActionSlots} from "../action/slot-projection";
import {actionSlots,lexicalMeasuredHead,quantifiedNominal} from "../action/certified-ports";
import {bindSelectedQuantity} from "../action/quantity";
import {medicationNominal} from "../action/nominal-theme";
import {discharge} from "../action/discharge";
import {initialAction} from "../action/initial";
import {administrationReference} from "./administration-reference";
import {elapsedPoint} from "./elapsed-point";
import type {LexicalHead,ClinicalAction} from "../action/terms";
import {courseBody} from "../program/completion";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import {appendAtPhase,lastProgramMember,replaceTerminalUnit} from "../program/sequence";
import {selectedUnion} from "./intersection";
import {occurrenceCeiling} from "./course-bounds";
import {timeSlots,TimeSlot,type TimeValue} from "./values";
import {realizeOwnedTime} from "./owned-time";
import {introducedPredecessor,selectedStep} from "./positive-phase";
/** A genuinely finite Repeat with an independent cadence licenses an
 * administration only upon discharge by ONE preceding positive regimen.
 * The selected Amount, Method, Route and Site are the very same original
 * operands; the repeated occurrence owns its new schedule. Neither a
 * classified cap alone, a procedure, nor an unresolved group is an antecedent. */
const head=boundedPort<{},LexicalHead>("repeat.elided-argument",{});
type RelativeFields={point:boolean;ceiling:boolean};
const relativeFields=boundedPort<RelativeFields,TimeValue>("repeat.elapsed-argument-fields",{point:oneOf(false,true),ceiling:oneOf(false,true)});
const relative=boundedPort<{},TimeValue>("repeat.local-elapsed",{});
interface Qualifier {readonly range:TextRange;readonly indication?:Indication;readonly guard?:HpsgInstructionConditionDaughter}
const qualification=boundedPort<{},Qualifier>("repeat.local-qualification",{});
type RepeatHead=LexicalHead&{repeatQuantity?:HpsgDoseFeature;qualification?:Qualifier;quantityReferenceOnly?:true;ownAdministration?:ClinicalAction};
const measured=boundedPort<{},RepeatHead>("repeat.selected-quantity-head",{});
const governedHead=boundedPort<{},RepeatHead>("repeat.locally-qualified-elapsed-head",{});
function selectedHead(a:ClinicalAction):RepeatHead {
 const i=a.indication,g=a.followUpCondition;
 return {...a.head!,frame:a.frame,directive:a.directive,repeatQuantity:a.repeatAmount?.amount??a.amount,ownAdministration:a.amount?a:undefined,
  qualification:g?{guard:g,range:{start:g.sourceStart,end:g.sourceEnd}}:i?{indication:i,range:i.range}:undefined};
}
const selectedRepeat=isOneOf(slot(actionSlots,"use"),"repeat","repeat-argument");
// Binding a provider-declared medicinal Amount can select a positive
// administration. It cannot erase the same source predicate's repeat valence.
const originalRepeat=[is(slot(actionSlots,"courseOperator"),"repeat"),
 isOneOf(slot(actionSlots,"use"),"repeat","repeat-defined","medication")];

function withNeed(h:RepeatHead,q:Qualifier):RepeatHead {return {...h,qualification:q};}
type Tail={tail:"single"|"nonpositive"};

type Obligation={tail:Tail["tail"]|"point"};
interface FollowUp {head:RepeatHead;time?:TimeValue}
const need={tail:oneOf("single","nonpositive","point")};
const elapsedDemand=boundedPort<Obligation,FollowUp>("repeat.original-elapsed-obligation",need);
const localDemand=boundedPort<Obligation,FollowUp>("repeat.local-recurrence",need);
const demand=boundedPort<Obligation,FollowUp>("repeat.requires-original-administration",need);
function qualifyPossibility(op:ModalOperator,v:FollowUp):FollowUp{
 return {...v,head:qualifiedHead(op,v.head)};
}
const limited=boundedPort<{},TimeValue>("repeat.elapsed-review",{});
function retained(m:CompositionMember|undefined,h:RepeatHead,t:TimeValue|undefined,marker:Transition):CompositionMember{
 const noun=h.qualification?.indication?h.qualification.range:undefined;
 const span={start:Math.min(h.source.range.start,t?.range.start??h.source.range.start,noun?.start??h.source.range.start),end:Math.max(h.frame.span.end,t?.range.end??0,noun?.end??0)},text=h.source.input.slice(span.start,span.end);
 // A finite IF scopes the dependent Action from outside; it is not one of
 // its original arguments or part of its predicate's wording.
 const extent={start:Math.min(span.start,h.qualification?.range.start??span.start),end:Math.max(span.end,h.qualification?.range.end??span.end)};
 const args=[...h.frame.args];for(const c of t?.daughters??[]){
  // Here a counted visit is an argument of the instruction, not a new
  // administration, time-of-day or a quantity of medicinal product.
  const a=c.argument;
  const visits=c.value.count??c.value.countMax;
  if(c.value.occurrenceCap&&t?.schedule.relativeAdministrationInterval){
   args.push({...a,quantity:undefined,occurrenceCap:c.value.occurrenceCap,authoredPhrase:true});
  }else if(visits!==undefined&&a.quantity&&(t?.schedule.period!==undefined||!!t?.schedule.relativeAdministrationInterval)){
   const upper=c.value.countMax!==undefined,labels=occurrenceCountLabels(visits,upper?"maximum":"bounded");
   args.push({...a,role:AdviceArgumentRole.Time,authoredPhrase:true,i18n:labels,normalized:labels.en,
    quantity:upper?{value:visits,comparator:"<="}:{value:visits}});
  }else args.push(visits!==undefined&&a.quantity?{...a,role:AdviceArgumentRole.Amount,normalized:"dose",quantity:{...a.quantity,unit:"dose"}}:
    c.value.period!==undefined?cadenceTimeArgument(c.value,c.sourceRange,a.text):a);
 }
 if(h.qualification?.indication)args.push(localIndicationArgument(h.qualification.indication,h.source.input));
 const frame=preserveSelectedActionOrigin(h.frame,{...h.frame,span,sourceText:text,args}),directive={...h.directive,frame};
 const elapsed=!!t?.schedule.relativeAdministrationInterval,unresolved=!t||elapsed||h.quantityReferenceOnly||h.frame.modality||h.qualification?{unresolvedFollowUpAmount:frame}:{};
 const instruction={frames:[frame],text,...(!elapsed?{wordingIntent:"selected-action-or-source" as const}:{}),attachment:"independent" as const};
 const guard=h.qualification?.guard;
 const scopes=guard?[{head:{},instructions:[instruction],condition:selectedInstructionCondition([frame],guard)}]:[];
 if(!m)return {key:[frame],sourceRange:extent,synsem:{head:{},valence:{instructionActions:[frame],instructionOnlyActions:[frame],
  instructionDirectives:[directive],instructions:[instruction]},cont:{...(scopes.length?{scopedAdministrations:scopes}:{}),...(marker.kind==="then"?{instructionRelationMarkers:[{kind:AdviceRelation.Then,sourceRange:marker.sourceRange}]}:{})}}};
 const v=m.synsem.valence,cont=scopes.length?{...m.synsem.cont,scopedAdministrations:[...(m.synsem.cont.scopedAdministrations??[]),...scopes]}:m.synsem.cont;
 return {...m,key:[m,frame],temporalBoundary:{before:m.temporalBoundary?.before},sourceRange:{start:m.sourceRange.start,end:extent.end},synsem:{...m.synsem,cont:marker.kind==="then"?{...cont,
  instructionRelations:[...(m.synsem.cont.instructionRelations??[]),{kind:AdviceRelation.Then,
    from:{administration:true,sourceRange:occurrenceRange(m.administration!)},to:{action:frame,sourceRange:span},sourceRange:marker.sourceRange}]}:cont,valence:{...v,...unresolved,
  instructionActions:[...(v.instructionActions??[]),frame],instructionDirectives:[...(v.instructionDirectives??[]),directive],
  instructions:[...(v.instructions??[]),instruction]}}};
}
const antecedent=boundedPort<{tail:"single"|"immediate"|"qualified"|"group"|"nonpositive"},{previous:import("../../domain").CompositionProgram;marker:Transition}>("repeat.original-antecedent",{tail:oneOf("single","immediate","qualified","group","nonpositive")});
export const dependentRepeatRules:GrammarFamily["phraseRules"]=[
 deriveUnary({id:"repeat.from-completed-antecedent",input:introducedPredecessor,out:antecedent,assign:{tail:fromLeft("tail")},selectedInputs:"left",realize:(_f,p)=>p.value}),
 // An overt AND can link a reference to its original antecedent. Unlike
 // Then it isn't a general phase mark; OR cannot discharge this relation.
 deriveBinary({id:"repeat.conjoined-antecedent",left:courseBody,right:connectivePort,out:antecedent,atStart:true,
  rightRequires:[is(slot(connectivePort,"kind"),"and")],assign:{tail:fromLeft("tail")},selectedInputs:"both",realize:(_f,p,m)=>({previous:p.value,marker:m.value})}),
 deriveUnary({id:"repeat.present-dependent-head",input:lexicalMeasuredHead,out:head,requires:[isOneOf(slot(lexicalMeasuredHead,"use"),"repeat","repeat-defined")],
  assign:{},selectedInputs:"left",realize:(_f,h)=>h.value}),
 // An elapsed point saturates a temporal argument, not a frequency. A
 // positive medicinal quantity is the original Repeat's own argument,
 // never a new independently executable Dose.
 deriveBinary({id:"repeat.selected-local-amount",left:actionSlots,right:quantifiedNominal,out:actionSlots,
  leftRequires:[selectedRepeat,is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"medicationTheme"),"empty")],
  rightRequires:[is(slot(quantifiedNominal,"basis"),"ordinary")],assign:{...forwardSlots(),basis:literal("ordinary"),selectedAmount:literal(true)},
  selectedInputs:"both",realize:(_f,h,n)=>bindSelectedQuantity({action:h.value},n.value,"repeat")}),
 deriveUnary({id:"repeat.recorded-amount",input:actionSlots,out:localDemand,
  requires:[is(slot(actionSlots,"use"),"repeat-argument"),is(slot(actionSlots,"selectedAmount"),true)],
  assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,a)=>({head:{...selectedHead(a.value),quantityReferenceOnly:true as const},time:a.value.standingTime})}),
 deriveUnary({id:"repeat.measured-elapsed-head",input:actionSlots,out:measured,requires:[...originalRepeat,is(slot(actionSlots,"selectedAmount"),true),
  is(slot(actionSlots,"selectedIndication"),false),is(slot(actionSlots,"selectedTime"),false),isOneOf(slot(actionSlots,"directiveMode"),"plain","direction")],
  assign:{},selectedInputs:"left",realize:(_f,a)=>selectedHead(a.value)}),
 deriveUnary({id:"repeat.elapsed-field",input:elapsedPoint,out:relativeFields,assign:{point:literal(true),ceiling:literal(false)},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveUnary({id:"repeat.occurrence-ceiling",input:occurrenceCeiling,out:relativeFields,assign:{point:literal(false),ceiling:literal(true)},selectedInputs:"left",realize:(_f,v)=>v.value}),
 disjointUnion({id:"repeat.independent-elapsed-fields",port:relativeFields,selectedInputs:"both",realize:(_f,a,b)=>selectedUnion(a.value,b.value)}),
 deriveUnary({id:"repeat.receives-elapsed-point",input:relativeFields,out:relative,requires:[is(slot(relativeFields,"point"),true)],assign:{},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveUnary({id:"repeat.qualified-elapsed",input:relativeFields,out:limited,requires:[is(slot(relativeFields,"point"),true),is(slot(relativeFields,"ceiling"),true)],assign:{},selectedInputs:"left",realize:(_f,t)=>t.value}),
 deriveUnary({id:"repeat.calendar-relative-point",input:elapsedPoint,out:limited,requires:[isOneOf(slot(elapsedPoint,"basis"),"fixed-civil","calendar")],assign:{},selectedInputs:"left",realize:(_f,t)=>t.value}),
 deriveBinary({id:"repeat.required-measured-elapsed",left:measured,right:elapsedPoint,out:elapsedDemand,rightRequires:[is(slot(elapsedPoint,"basis"),"elapsed")],assign:{tail:literal("point")},selectedInputs:"both",
  realize:(_f,h,t)=>({head:h.value,time:t.value})}),
 ...([[head,relative],[measured,limited]] as const).map(([input,operand])=>deriveBinary({id:"repeat.selected-elapsed/"+input.id,left:input,right:operand,out:elapsedDemand,
  assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,h,t)=>({head:h.value,time:t.value})})),
 deriveUnary({id:"repeat.accept-original-elapsed",input:elapsedDemand,out:localDemand,assign:{tail:fromLeft("tail")},selectedInputs:"left",realize:(_f,t)=>t.value}),
 deriveBinary({id:"repeat.selected-dose-reference",left:lexicalMeasuredHead,right:medicationNominal,out:actionSlots,
  leftRequires:[isOneOf(slot(lexicalMeasuredHead,"use"),"repeat","repeat-defined")],rightRequires:[is(slot(medicationNominal,"concept"),"medication-dose")],
  assign:{...freshActionSlots(),medicationTheme:literal("stated")},selectedInputs:"both",realize:(_f,h,n)=>discharge({action:initialAction(h.value)},n.value,n.value.argument.role).action}),
 deriveUnary({id:"repeat.original-need",input:completedIndication,out:qualification,assign:{},selectedInputs:"left",realize:(_f,q)=>({range:q.value.range,indication:q.value})}),
 deriveUnary({id:"repeat.original-guard",input:guardPort,out:qualification,assign:{},selectedInputs:"left",realize:(_f,q)=>({range:{start:q.value.sourceStart,end:q.value.sourceEnd},guard:q.value})}),
 // One local owner receives its genuine amount, indication and disjoint Time
 // through the same open-valence mechanism as its positive counterpart. The
 // marker never supplies a drug or places a schedule on the prior positive.
 deriveBinary({id:"repeat.select-local-qualification",left:actionSlots,right:qualification,out:actionSlots,
  leftRequires:[selectedRepeat,is(slot(actionSlots,"selectedIndication"),false)],
  assign:{...forwardSlots(),selectedIndication:literal(true)},selectedInputs:"both",
  realize:(_f,h,q)=>({...h.value,indication:q.value.indication,followUpCondition:q.value.guard})}),
 ...(["standing","local","qualified"] as const).map(kind=>deriveUnary({id:"repeat.selected-standing-authority/"+kind,input:actionSlots,out:localDemand,
  requires:[...originalRepeat,is(slot(actionSlots,"selectedTime"),true),is(slot(actionSlots,"selectedIndication"),kind==="qualified"),
   ...(kind==="qualified"?[]:[is(slot(actionSlots,"cadence"),kind==="standing")])],
  assign:{tail:literal(kind==="standing"?"single":"nonpositive")},selectedInputs:"left",realize:(_f,a)=>({head:selectedHead(a.value),time:a.value.standingTime!})})),
 // An explicitly authored dependent, even with elided medicine or timing,
 // is still its antecedent's instruction. Missing timing is not a visit.
 deriveUnary({id:"repeat.no-time",input:actionSlots,out:localDemand,requires:[...originalRepeat,is(slot(actionSlots,"selectedTime"),false)],
  assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,a)=>({head:selectedHead(a.value)})}),
 // A stipulated elapsed interval is not a repeat cadence. A qualification
 // leaves its original point relative and the subsequent use nonmandatory.
 deriveUnary({id:"repeat.qualified-elapsed-head",input:actionSlots,out:governedHead,requires:[...originalRepeat,is(slot(actionSlots,"selectedIndication"),true),is(slot(actionSlots,"selectedTime"),false)],
  assign:{},selectedInputs:"left",realize:(_f,a)=>selectedHead(a.value)}),
 deriveBinary({id:"repeat.qualified-elapsed-point",left:governedHead,right:relative,out:demand,assign:{tail:literal("nonpositive")},selectedInputs:"both",
  realize:(_f,h,t)=>({head:h.value,time:t.value})}),
 deriveBinary({id:"repeat.final-indication",left:elapsedDemand,right:qualification,out:demand,assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,t,q)=>({...t.value,head:withNeed(t.value.head,q.value)})}),
 // A measured original medication can refer to an earlier administration
 // without becoming a second standing prescription. Both the required
 // medicine and the measured reference are genuine selected constituents.
 deriveBinary({id:"action.measured-reference-obligation",left:actionSlots,right:administrationReference,out:elapsedDemand,
  leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"ordinary"),
   is(slot(actionSlots,"selectedTime"),false),is(slot(actionSlots,"directiveMode"),"plain")],
  assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,a,t)=>({head:{...selectedHead(a.value),quantityReferenceOnly:true as const},time:t.value})}),
 deriveUnary({id:"repeat.unmarked-obligation",input:localDemand,out:demand,assign:{tail:fromLeft("tail")},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveBinary({id:"directive.possible-dependent-action",left:possibility,right:localDemand,out:demand,assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,p,v)=>qualifyPossibility(p.value,v.value)}),
 // The contingent prescription remains visible with its original condition.
 // This is an instruction about that exact participant, never a scheduled
 // transmission of an unconditional amount or cadence.
 deriveBinary({id:"repeat.retain-qualified-reference",left:antecedent,right:demand,out:courseBody,atStart:true,
  leftRequires:[is(slot(antecedent,"tail"),"qualified")],assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,b,r)=>{
   const {previous,marker}=b.value;return replaceTerminalUnit(previous,retained(lastProgramMember(previous),r.value.head,r.value.time,marker));}}),
 deriveBinary({id:"repeat.preserve-unresolved-reference",left:antecedent,right:demand,out:courseBody,atStart:true,
  leftRequires:[isOneOf(slot(antecedent,"tail"),"group","nonpositive")],assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,b,r)=>{
   const {previous,marker}=b.value,member=retained(undefined,r.value.head,r.value.time,marker);
   // The outside instruction is not silently attributed to one OR branch.
   return appendAtPhase(previous,{key:member.key,members:[member],links:[]},{kind:"independent",implicit:true,sourceRange:marker.sourceRange},marker.key,false);}}),
 deriveBinary({id:"repeat.unlocated-positive-reference",left:antecedent,right:demand,out:courseBody,atStart:true,
  leftRequires:[is(slot(antecedent,"tail"),"single")],rightRequires:[is(slot(demand,"tail"),"point")],assign:{tail:literal("nonpositive")},selectedInputs:"both",
  realize:(_f,b,r)=>{const {previous,marker}=b.value;return replaceTerminalUnit(previous,retained(lastProgramMember(previous),r.value.head,r.value.time,marker));}}),
 deriveBinary({id:"repeat.original-measured-point",left:antecedent,right:demand,out:courseBody,atStart:true,
  leftRequires:[is(slot(antecedent,"tail"),"immediate")],rightRequires:[is(slot(demand,"tail"),"point")],assign:{tail:literal("single")},weight:1,selectedInputs:"both",
  realize:(_f,b,r)=>{
   const {previous,marker}=b.value,h=r.value.head,t=r.value.time!,prior=lastProgramMember(previous);
   const range={start:h.source.range.start,end:t.range.end},interval=t.schedule.relativeAdministrationInterval!;
   const frame=preserveSelectedActionOrigin(h.frame,{...h.frame,span:range,sourceText:h.source.input.slice(range.start,range.end),args:[...h.frame.args,t.daughters![0].argument]});
   const d={...h.repeatQuantity!,attachmentClass:"administration" as const,actionBinding:{...h.repeatQuantity!.actionBinding!,frame}};
   const m:CompositionMember={key:[frame,d],sourceRange:range,administration:{owner:frame,quantity:d},temporalBoundary:{after:frame,before:frame},
    synsem:{head:{dose:d,method:prior.synsem.head.method,route:prior.synsem.head.route},valence:{site:prior.synsem.valence.site,instructionActions:[frame],instructionDirectives:[{...h.directive,frame}]},cont:{}}};
   const next=realizeOwnedTime(m,t,frame,"administration",{...t.schedule,count:1,administrationOffsetMinutes:fixedIntervalMinutes(interval.value,interval.unit)!});
   return selectedStep(previous,{key:next.key,members:[next],links:[]},marker,frame);
  }}),
 // An optional, permission-only, or otherwise nonexecuting request is
 // retained as an instruction. It must not outrank a provider's independently
 // licensed measured regimen merely because its predicate is anaphoric.
 deriveBinary({id:"repeat.retain-local-instruction",left:antecedent,right:demand,out:courseBody,atStart:true,
  leftRequires:[isOneOf(slot(antecedent,"tail"),"single","immediate")],rightRequires:[is(slot(demand,"tail"),"nonpositive")],assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,b,r)=>{
   const {previous,marker}=b.value;return replaceTerminalUnit(previous,retained(lastProgramMember(previous),r.value.head,r.value.time,marker));}}),
 // Satisfying a required anaphor against its positively identified antecedent
 // is more specific than the unmarked juxtaposition of two prescriptions.
 deriveBinary({id:"repeat.bind-unique-antecedent",left:antecedent,right:demand,out:courseBody,atStart:true,weight:1,
  leftRequires:[isOneOf(slot(antecedent,"tail"),"single","immediate")],rightRequires:[is(slot(demand,"tail"),"single")],assign:{tail:literal("single")},selectedInputs:"both",realize:(_f,b,r)=>{
    const {previous,marker}=b.value,{head:h,time:t}=r.value,prior=lastProgramMember(previous),d=prior.administration!;
    // An unplaced administration followed by an anaphoric standing cadence
    // has one scheduled occurrence type, not an unscheduled loading phase plus
    // a second prescription. The same positive tail has been accepted either
    // way; this only realizes the selected original owner and clinical payload.
    // Runtime (e.g. infuse OVER 2h) is an attribute of each administration,
    // never a placement in the regimen. An authored point, different Amount,
    // explicit step, cap or contingent follow-up cannot establish this reading.
    const old=prior.synsem.head.schedule;
    if(marker.kind==="boundary"&&!marker.reference&&!h.repeatQuantity&&!h.qualification&&t&&
       (t.slots&TimeSlot.Cadence)&&!(t.slots&~(TimeSlot.Cadence|TimeSlot.Clock|TimeSlot.Anchor|TimeSlot.Calendar))&&
       !(old&&(timeSlots(old)&~TimeSlot.OccurrenceDuration))&&!prior.synsem.cont.clinicalAdjunct){
      const original={...t,origins:[h.frame,...t.origins]};
      const m=realizeOwnedTime(prior,original,occurrenceSource(d),"administration"),head=m.synsem.head;
      const selected=old?{...m,synsem:{...m.synsem,head:{...head,schedule:{...old,...head.schedule}}}}:m;
      return replaceTerminalUnit(previous,selected);
    }
    if(h.ownAdministration){
      // Its independently dose-defining predicate retains the very same
      // Amount, Method and qualifiers. Only its relation to the actual
      // earlier administration changes from independent to successive.
      const local=publishActionMember(h.ownAdministration);
      return selectedStep(previous,{key:local.key,members:[local],links:[]},marker,h.frame);
    }
    const dose=h.repeatQuantity?{...h.repeatQuantity,attachmentClass:"administration" as const}:d.quantity;
    const local:CompositionMember={key:[h,d.owner,dose],sourceRange:h.source.range,
      administration:{owner:h.frame,quantity:dose},temporalBoundary:{before:h.frame,after:h.frame},
      synsem:{head:{dose,method:prior.synsem.head.method,route:prior.synsem.head.route},
       valence:{site:prior.synsem.valence.site},cont:{}}};
    const selected=realizeOwnedTime(local,t!,h.frame,"administration");
    return selectedStep(previous,{key:selected.key,members:[selected],links:[]},marker,h.frame);
  }})
];
