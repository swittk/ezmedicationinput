import {completedIndication} from "../indication";
import {localIndicationArgument,type Indication} from "../indication/meaning";
import {possibility,type Possibility} from "../directive-scope/possibility";
import {fixedIntervalMinutes} from "../../../timing-period";
import {guardPort} from "../directive-scope/condition";
import {selectedInstructionCondition} from "../directive-scope/publication";
import type {TextRange} from "../../../types";
import type {HpsgInstructionConditionDaughter,HpsgDoseFeature} from "../../../hpsg/signature";
import {occurrenceRange} from "../../domain";
import type {GrammarFamily} from "../../family";
import {boundedPort,deriveUnary,deriveBinary,disjointUnion,literal,oneOf,fromLeft,fromRight,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import {occurrenceCountLabels} from "../../../locale-realization";
import {cadenceTimeArgument} from "../../../hpsg/cadence-argument";
import {AdviceArgumentRole,AdviceRelation} from "../../../types";
import type {Transition} from "./phase-reference";
import type {CompositionMember} from "../../domain";
import {lexicalMeasuredHead,quantifiedNominal} from "../action/certified-ports";
import {bindSelectedQuantity} from "../action/quantity";
import {medicationNominal} from "../action/nominal-theme";
import {discharge} from "../action/discharge";
import {initialAction} from "../action/initial";
import {elapsedPoint} from "./elapsed-point";
import type {LexicalHead} from "../action/terms";
import {courseBody} from "../program/completion";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import {appendAtPhase,lastProgramMember,replaceTerminalUnit} from "../program/sequence";
import {standingTime,selectedUnion} from "./intersection";
import {occurrenceCeiling} from "./course-bounds";
import type {TimeValue} from "./values";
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
type RepeatHead=LexicalHead&{repeatQuantity?:HpsgDoseFeature;qualification?:Qualifier};
const measured=boundedPort<{},RepeatHead>("repeat.selected-quantity-head",{});
const positiveHead=boundedPort<{},RepeatHead>("repeat.complete-head",{});
const indicatedHead=boundedPort<{},RepeatHead>("repeat.qualified-head",{});
function withNeed(h:RepeatHead,q:Qualifier):RepeatHead {return {...h,qualification:q};}
type Tail={tail:"single"|"nonpositive"};
const outcomes={tail:oneOf("single","nonpositive")};
const cadence=boundedPort<Tail,TimeValue>("repeat.authored-timing",outcomes);
type Obligation={tail:Tail["tail"]|"point"};
interface FollowUp {head:RepeatHead;time:TimeValue}
const need={tail:oneOf("single","nonpositive","point")};
const localDemand=boundedPort<Obligation,FollowUp>("repeat.local-recurrence",need);
const demand=boundedPort<Obligation,FollowUp>("repeat.requires-original-administration",need);
function qualifyPossibility(op:Possibility,v:FollowUp):FollowUp{
 const h=v.head,range={start:op.source.range.start,end:h.source.range.end};
 const source={...h.source,first:op.source.first,range,text:h.source.input.slice(range.start,range.end)};
 const frame=preserveSelectedActionOrigin(h.frame,{...h.frame,span:{start:range.start,end:h.frame.span.end},force:op.force??h.frame.force,modality:op.modality});
 return {...v,head:{...h,source,frame,directive:{...h.directive,frame}}};
}
const limited=boundedPort<{},TimeValue>("repeat.elapsed-review",{});
function retained(m:CompositionMember|undefined,h:RepeatHead,t:TimeValue,marker:Transition):CompositionMember{
 const span={start:h.source.range.start,end:Math.max(t.range.end,h.qualification?.range.end??0)},text=h.source.input.slice(span.start,span.end);
 const args=[...h.frame.args];for(const c of t.daughters??[]){
  // Here a counted visit is an argument of the instruction, not a new
  // administration, time-of-day or a quantity of medicinal product.
  const a=c.argument;
  const visits=c.value.count??c.value.countMax;
  if(c.value.occurrenceCap&&t.schedule.relativeAdministrationInterval){
   args.push({...a,quantity:undefined,occurrenceCap:c.value.occurrenceCap,authoredPhrase:true});
  }else if(visits!==undefined&&a.quantity&&(t.schedule.period!==undefined||!!t.schedule.relativeAdministrationInterval)){
   const upper=c.value.countMax!==undefined,labels=occurrenceCountLabels(visits,upper?"maximum":"bounded");
   args.push({...a,role:AdviceArgumentRole.Time,authoredPhrase:true,i18n:labels,normalized:labels.en,
    quantity:upper?{value:visits,comparator:"<="}:{value:visits}});
  }else args.push(visits!==undefined&&a.quantity?{...a,role:AdviceArgumentRole.Amount,normalized:"dose",quantity:{...a.quantity,unit:"dose"}}:
    c.value.period!==undefined?cadenceTimeArgument(c.value,c.sourceRange,a.text):a);
 }
 if(h.qualification?.indication)args.push(localIndicationArgument(h.qualification.indication,h.source.input));
 const frame=preserveSelectedActionOrigin(h.frame,{...h.frame,span,sourceText:text,args}),directive={...h.directive,frame};
 const elapsed=!!t.schedule.relativeAdministrationInterval,unresolved=elapsed||h.frame.modality||h.qualification?{unresolvedFollowUpAmount:frame}:{};
 const instruction={frames:[frame],text,...(!elapsed?{wordingIntent:"selected-action-or-source" as const}:{}),attachment:"independent" as const};
 const guard=h.qualification?.guard;
 const scopes=guard?[{head:{},instructions:[instruction],condition:selectedInstructionCondition([frame],guard)}]:[];
 if(!m)return {key:[frame],sourceRange:span,synsem:{head:{},valence:{instructionActions:[frame],instructionOnlyActions:[frame],
  instructionDirectives:[directive],instructions:[instruction]},cont:{...(scopes.length?{scopedAdministrations:scopes}:{}),...(marker.kind==="then"?{instructionRelationMarkers:[{kind:AdviceRelation.Then,sourceRange:marker.sourceRange}]}:{})}}};
 const v=m.synsem.valence,cont=scopes.length?{...m.synsem.cont,scopedAdministrations:[...(m.synsem.cont.scopedAdministrations??[]),...scopes]}:m.synsem.cont;
 return {...m,key:[m,frame],temporalBoundary:{before:m.temporalBoundary?.before},sourceRange:{start:m.sourceRange.start,end:span.end},synsem:{...m.synsem,cont:marker.kind==="then"?{...cont,
  instructionRelations:[...(m.synsem.cont.instructionRelations??[]),{kind:AdviceRelation.Then,
    from:{administration:true,sourceRange:occurrenceRange(m.administration!)},to:{action:frame,sourceRange:span},sourceRange:marker.sourceRange}]}:cont,valence:{...v,...unresolved,
  instructionActions:[...(v.instructionActions??[]),frame],instructionDirectives:[...(v.instructionDirectives??[]),directive],
  instructions:[...(v.instructions??[]),instruction]}}};
}
export const dependentRepeatRules:GrammarFamily["phraseRules"]=[
 deriveUnary({id:"repeat.present-dependent-head",input:lexicalMeasuredHead,out:head,requires:[is(slot(lexicalMeasuredHead,"use"),"repeat")],
  assign:{},selectedInputs:"left",realize:(_f,h)=>h.value}),
 // An elapsed point saturates a temporal argument, not a frequency. A
 // positive medicinal quantity is the original Repeat's own argument,
 // never a new independently executable Dose.
 deriveBinary({id:"repeat.selected-local-amount",left:head,right:quantifiedNominal,out:measured,rightRequires:[is(slot(quantifiedNominal,"basis"),"ordinary")],
  assign:{},selectedInputs:"both",realize:(_f,h,n)=>{const a=bindSelectedQuantity({action:initialAction(h.value)},n.value,"repeat");
   return {...h.value,frame:a.frame,directive:a.directive,repeatQuantity:a.repeatAmount!.amount};}}),
 deriveUnary({id:"repeat.elapsed-field",input:elapsedPoint,out:relativeFields,assign:{point:literal(true),ceiling:literal(false)},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveUnary({id:"repeat.occurrence-ceiling",input:occurrenceCeiling,out:relativeFields,assign:{point:literal(false),ceiling:literal(true)},selectedInputs:"left",realize:(_f,v)=>v.value}),
 disjointUnion({id:"repeat.independent-elapsed-fields",port:relativeFields,selectedInputs:"both",realize:(_f,a,b)=>selectedUnion(a.value,b.value)}),
 deriveUnary({id:"repeat.receives-elapsed-point",input:relativeFields,out:relative,requires:[is(slot(relativeFields,"point"),true)],assign:{},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveUnary({id:"repeat.qualified-elapsed",input:relativeFields,out:limited,requires:[is(slot(relativeFields,"point"),true),is(slot(relativeFields,"ceiling"),true)],assign:{},selectedInputs:"left",realize:(_f,t)=>t.value}),
 deriveUnary({id:"repeat.calendar-relative-point",input:elapsedPoint,out:limited,requires:[isOneOf(slot(elapsedPoint,"basis"),"fixed-civil","calendar")],assign:{},selectedInputs:"left",realize:(_f,t)=>t.value}),
 deriveBinary({id:"repeat.required-measured-elapsed",left:measured,right:elapsedPoint,out:localDemand,rightRequires:[is(slot(elapsedPoint,"basis"),"elapsed")],assign:{tail:literal("point")},selectedInputs:"both",
  realize:(_f,h,t)=>({head:h.value,time:t.value})}),
 ...([[head,relative],[measured,limited]] as const).map(([input,operand])=>deriveBinary({id:"repeat.selected-elapsed/"+input.id,left:input,right:operand,out:localDemand,
  assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,h,t)=>({head:h.value,time:t.value})})),
 deriveUnary({id:"repeat.cadence-license",input:standingTime,out:cadence,requires:[is(slot(standingTime,"cadence"),true)],
  assign:{tail:literal("single")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveUnary({id:"repeat.nonstanding-timing",input:standingTime,out:cadence,requires:[is(slot(standingTime,"cadence"),false)],
  assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveBinary({id:"repeat.selected-dose-reference",left:head,right:medicationNominal,out:positiveHead,rightRequires:[is(slot(medicationNominal,"concept"),"medication-dose")],
  assign:{},selectedInputs:"both",realize:(_f,h,n)=>{const a=discharge({action:initialAction(h.value)},n.value,n.value.argument.role).action;
    return {...h.value,frame:a.frame,directive:a.directive};}}),
 ...[head,measured].map(p=>deriveUnary({id:"repeat.complete-nominal/"+p.id,input:p,out:positiveHead,assign:{},selectedInputs:"left",realize:(_f,h)=>h.value})),
 deriveUnary({id:"repeat.original-need",input:completedIndication,out:qualification,assign:{},selectedInputs:"left",realize:(_f,q)=>({range:q.value.range,indication:q.value})}),
 deriveUnary({id:"repeat.original-guard",input:guardPort,out:qualification,assign:{},selectedInputs:"left",realize:(_f,q)=>({range:{start:q.value.sourceStart,end:q.value.sourceEnd},guard:q.value})}),
 deriveBinary({id:"repeat.indicated-nominal",left:positiveHead,right:qualification,out:indicatedHead,assign:{},selectedInputs:"both",
  realize:(_f,h,q)=>withNeed(h.value,q.value)}),
 deriveBinary({id:"repeat.indicated-timing",left:indicatedHead,right:standingTime,out:demand,assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,h,t)=>({head:h.value,time:t.value})}),
 deriveBinary({id:"repeat.final-indication",left:localDemand,right:qualification,out:demand,assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,t,q)=>({...t.value,head:withNeed(t.value.head,q.value)})}),
 deriveBinary({id:"repeat.select-local-timing",left:positiveHead,right:cadence,out:localDemand,assign:{tail:fromRight("tail")},selectedInputs:"both",
  realize:(_f,h,t)=>({head:h.value,time:t.value})}),
 deriveUnary({id:"repeat.unmarked-obligation",input:localDemand,out:demand,assign:{tail:fromLeft("tail")},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveBinary({id:"directive.possible-dependent-action",left:possibility,right:localDemand,out:demand,assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,p,v)=>qualifyPossibility(p.value,v.value)}),
 // The contingent prescription remains visible with its original condition.
 // This is an instruction about that exact participant, never a scheduled
 // transmission of an unconditional amount or cadence.
 deriveBinary({id:"repeat.retain-qualified-reference",left:introducedPredecessor,right:demand,out:courseBody,atStart:true,
  leftRequires:[is(slot(introducedPredecessor,"tail"),"qualified")],assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,b,r)=>{
   const {previous,marker}=b.value;return replaceTerminalUnit(previous,retained(lastProgramMember(previous),r.value.head,r.value.time,marker));}}),
 deriveBinary({id:"repeat.preserve-unresolved-reference",left:introducedPredecessor,right:demand,out:courseBody,atStart:true,
  leftRequires:[isOneOf(slot(introducedPredecessor,"tail"),"group","nonpositive")],assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,b,r)=>{
   const {previous,marker}=b.value,member=retained(undefined,r.value.head,r.value.time,marker);
   // The outside instruction is not silently attributed to one OR branch.
   return appendAtPhase(previous,{key:member.key,members:[member],links:[]},{kind:"independent",implicit:true,sourceRange:marker.sourceRange},marker.key,false);}}),
 deriveBinary({id:"repeat.unlocated-positive-reference",left:introducedPredecessor,right:demand,out:courseBody,atStart:true,
  leftRequires:[is(slot(introducedPredecessor,"tail"),"single")],rightRequires:[is(slot(demand,"tail"),"point")],assign:{tail:literal("nonpositive")},selectedInputs:"both",
  realize:(_f,b,r)=>{const {previous,marker}=b.value;return replaceTerminalUnit(previous,retained(lastProgramMember(previous),r.value.head,r.value.time,marker));}}),
 deriveBinary({id:"repeat.original-measured-point",left:introducedPredecessor,right:demand,out:courseBody,atStart:true,
  leftRequires:[is(slot(introducedPredecessor,"tail"),"immediate")],rightRequires:[is(slot(demand,"tail"),"point")],assign:{tail:literal("single")},selectedInputs:"both",
  realize:(_f,b,r)=>{
   const {previous,marker}=b.value,{head:h,time:t}=r.value,prior=lastProgramMember(previous);
   const range={start:h.source.range.start,end:t.range.end},interval=t.schedule.relativeAdministrationInterval!;
   const frame=preserveSelectedActionOrigin(h.frame,{...h.frame,span:range,sourceText:h.source.input.slice(range.start,range.end),args:[...h.frame.args,t.daughters![0].argument]});
   const d={...h.repeatQuantity!,attachmentClass:"administration" as const,actionBinding:{...h.repeatQuantity!.actionBinding!,frame}};
   const m:CompositionMember={key:[frame,d],sourceRange:range,administration:{owner:frame,quantity:d},temporalBoundary:{after:frame,before:frame},
    synsem:{head:{dose:d,method:prior.synsem.head.method,route:prior.synsem.head.route},valence:{site:prior.synsem.valence.site,instructionActions:[frame],instructionDirectives:[{...h.directive,frame}]},cont:{}}};
   const next=realizeOwnedTime(m,t,frame,"administration",{...t.schedule,count:1,administrationOffsetMinutes:fixedIntervalMinutes(interval.value,interval.unit)!});
   return selectedStep(previous,{key:next.key,members:[next],links:[]},marker,frame);
  }}),
 deriveBinary({id:"repeat.bind-unique-antecedent",left:introducedPredecessor,right:demand,out:courseBody,atStart:true,
  leftRequires:[isOneOf(slot(introducedPredecessor,"tail"),"single","immediate")],rightRequires:[isOneOf(slot(demand,"tail"),"single","nonpositive")],assign:{tail:fromRight("tail")},selectedInputs:"both",realize:(f,b,r)=>{
    const {previous,marker}=b.value,{head:h,time:t}=r.value,prior=lastProgramMember(previous),d=prior.administration!;
    if(f.tail==="nonpositive")return replaceTerminalUnit(previous,retained(prior,h,t,marker));
    const dose=h.repeatQuantity?{...h.repeatQuantity,attachmentClass:"administration" as const}:d.quantity;
    const local:CompositionMember={key:[h,d.owner,dose],sourceRange:h.source.range,
      administration:{owner:h.frame,quantity:dose},temporalBoundary:{before:h.frame,after:h.frame},
      synsem:{head:{dose,method:prior.synsem.head.method,route:prior.synsem.head.route},
       valence:{site:prior.synsem.valence.site},cont:{}}};
    const selected=realizeOwnedTime(local,t,h.frame,"administration");
    return selectedStep(previous,{key:selected.key,members:[selected],links:[]},marker,h.frame);
  }})
];
