import {occurrenceRange} from "../../domain";
import type {GrammarFamily} from "../../family";
import {boundedPort,deriveUnary,deriveBinary,disjointUnion,literal,oneOf,fromRight,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import {occurrenceCountLabels} from "../../../locale-realization";
import {cadenceTimeArgument} from "../../../hpsg/cadence-argument";
import {AdviceArgumentRole,AdviceRelation} from "../../../types";
import type {Transition} from "./phase-reference";
import type {CompositionMember} from "../../domain";
import {lexicalMeasuredHead,quantifiedNominal} from "../action/certified-ports";
import {bindSelectedQuantity} from "../action/quantity";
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
const measured=boundedPort<{},LexicalHead>("repeat.selected-quantity-head",{});
type Tail={tail:"single"|"nonpositive"};
const outcomes={tail:oneOf("single","nonpositive")};
const cadence=boundedPort<Tail,TimeValue>("repeat.authored-timing",outcomes);
const demand=boundedPort<Tail, {head:LexicalHead;time:TimeValue}>("repeat.requires-original-administration",outcomes);
function retained(m:CompositionMember|undefined,h:LexicalHead,t:TimeValue,marker:Transition):CompositionMember{
 const span={start:h.source.range.start,end:t.range.end},text=h.source.input.slice(span.start,span.end);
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
 const frame=preserveSelectedActionOrigin(h.frame,{...h.frame,span,sourceText:text,args}),directive={...h.directive,frame};
 const elapsed=!!t.schedule.relativeAdministrationInterval,unresolved=elapsed?{unresolvedFollowUpAmount:frame}:{};
 const instruction={frames:[frame],text,...(!elapsed?{wordingIntent:"selected-action-or-source" as const}:{}),attachment:"independent" as const};
 if(!m)return {key:[frame],sourceRange:span,synsem:{head:{},valence:{instructionActions:[frame],instructionOnlyActions:[frame],
  instructionDirectives:[directive],instructions:[instruction]},cont:marker.kind==="then"?{instructionRelationMarkers:[{kind:AdviceRelation.Then,sourceRange:marker.sourceRange}]}:{}}};
 const v=m.synsem.valence;
 return {...m,key:[m,frame],temporalBoundary:{before:m.temporalBoundary?.before},sourceRange:{start:m.sourceRange.start,end:span.end},synsem:{...m.synsem,cont:marker.kind==="then"?{...m.synsem.cont,
  instructionRelations:[...(m.synsem.cont.instructionRelations??[]),{kind:AdviceRelation.Then,
    from:{administration:true,sourceRange:occurrenceRange(m.administration!)},to:{action:frame,sourceRange:span},sourceRange:marker.sourceRange}]}:m.synsem.cont,valence:{...v,...unresolved,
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
   return {...h.value,frame:a.frame,directive:a.directive};}}),
 deriveUnary({id:"repeat.elapsed-field",input:elapsedPoint,out:relativeFields,assign:{point:literal(true),ceiling:literal(false)},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveUnary({id:"repeat.occurrence-ceiling",input:occurrenceCeiling,out:relativeFields,assign:{point:literal(false),ceiling:literal(true)},selectedInputs:"left",realize:(_f,v)=>v.value}),
 disjointUnion({id:"repeat.independent-elapsed-fields",port:relativeFields,selectedInputs:"both",realize:(_f,a,b)=>selectedUnion(a.value,b.value)}),
 deriveUnary({id:"repeat.receives-elapsed-point",input:relativeFields,out:relative,requires:[is(slot(relativeFields,"point"),true)],assign:{},selectedInputs:"left",realize:(_f,v)=>v.value}),
 ...[head,measured].map(input=>deriveBinary({id:"repeat.selected-elapsed/"+input.id,left:input,right:relative,out:demand,
  assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,h,t)=>({head:h.value,time:t.value})})),
 deriveUnary({id:"repeat.cadence-license",input:standingTime,out:cadence,requires:[is(slot(standingTime,"cadence"),true)],
  assign:{tail:literal("single")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveUnary({id:"repeat.nonstanding-timing",input:standingTime,out:cadence,requires:[is(slot(standingTime,"cadence"),false)],
  assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveBinary({id:"repeat.select-local-timing",left:head,right:cadence,out:demand,assign:{tail:fromRight("tail")},selectedInputs:"both",
  realize:(_f,h,t)=>({head:h.value,time:t.value})}),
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
 deriveBinary({id:"repeat.bind-unique-antecedent",left:introducedPredecessor,right:demand,out:courseBody,atStart:true,
  leftRequires:[is(slot(introducedPredecessor,"tail"),"single")],assign:{tail:fromRight("tail")},selectedInputs:"both",realize:(f,b,r)=>{
    const {previous,marker}=b.value,{head:h,time:t}=r.value,prior=lastProgramMember(previous),d=prior.administration!;
    if(f.tail==="nonpositive")return replaceTerminalUnit(previous,retained(prior,h,t,marker));
    const local:CompositionMember={key:[h,d.owner,d.quantity],sourceRange:h.source.range,
      administration:{owner:h.frame,quantity:d.quantity},temporalBoundary:{before:h.frame,after:h.frame},
      synsem:{head:{dose:d.quantity,method:prior.synsem.head.method,route:prior.synsem.head.route},
       valence:{site:prior.synsem.valence.site},cont:{}}};
    const selected=realizeOwnedTime(local,t,h.frame,"administration");
    return selectedStep(previous,{key:selected.key,members:[selected],links:[]},marker,h.frame);
  }})
];
