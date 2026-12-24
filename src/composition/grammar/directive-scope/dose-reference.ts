import {attachDatedWithholding,attachVisitWithholding} from "./dated-withholding";
import {offerNonadministeringMember,nonadministeringBlocks} from "./nonadministering";
import {positionedDose,doseSlotNominalRules,originalDosePosition} from "./dose-slot-nominal";
import {boundedPort,deriveUnary,deriveBinary,slot,literal,oneOf,fromLeft,fromRight,lexRead,lexicalVocabulary,tokenText,declaredLexical} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {CompositionMember,CompositionProgram} from "../../domain";
import {bareMeasure,lexicalMeasuredHead,flag,methodIdentity} from "../action/certified-ports";
import {medicationNominal} from "../action/nominal-theme";
import {initialAction} from "../action/initial";
import {discharge} from "../action/discharge";
import {positiveMeasuredTerm} from "../program/completion";
import {sharedPrescription,type SharedPrescription,type PrescriptionModifier} from "../program/shared-prescription";
import {clinicalSourceRegion} from "../program/source-region";
import {instructionExterior,overtInstructionBoundary} from "../coordination/overt-command";
import type {HpsgInstructionConditionDaughter} from "../../../hpsg/signature";
import {scopeHolder,qualified} from "./scope-attachment";
import {instructionMember} from "./publication";
import {directiveReading,withSignedArguments,type SignedAction} from "./signed-result";
import {refineMedicationInstructionWithholdingSense} from "../../../instruction-action-terminology";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import {DOSE_TARGET_QUANTIFIERS} from "../../../hpsg/lexical-classes";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {determined} from "../nominal/determiner";
import type {Source,LocalNominal,ClinicalAction} from "../action/terms";
import {AdviceRelation, type TextRange} from "../../../types";
import {bindSelectedQuantity} from "../action/quantity";
import {civilWindow,incompleteCivilWindow,civilWindowEndpoint} from "../temporal/civil-window";
import {positionalTime,selectedUnion} from "../temporal/intersection";
import {calendarOperands,fencedCalendarOperands} from "../temporal/exception";
import type {TimeValue} from "../temporal/values";
import {punctuationPort,hardBoundaryPort} from "../program/terminal";
import {until} from "../temporal/event-course-boundary";
import {withClinicalPredicate,withBoundWithholding} from "./eligibility";

const roles=oneOf("whole","selected");
type Count="all"|"both";
type Facet={extent:"whole"|"selected";positionOpen:boolean;wholeDose:boolean};
const address={extent:roles,positionOpen:flag,wholeDose:flag};
const countRows=[...DOSE_TARGET_QUANTIFIERS].map(([surface,value])=>({value,words:lexVocabulary(surface).map(t=>t.lower)}));
const counts=lexicalVocabulary<typeof countRows[number],Token>(countRows,r=>r.words,tokenText<Token>("lower"));
export const doseTargetCount=boundedPort<{}, {source:Source;value:Count}>("nominal.dose-target-quantifier",{},
 declaredLexical<typeof counts,{},Source,{source:Source;value:Count}>(counts,{},{realize:({match,source})=>({source,value:match.row.value})},{source:"occurrence"}));
export const doseObject=boundedPort<Facet,{nominal:LocalNominal;quantifier?:Count;when?:import("../../../types").EventTiming}>("directive-reference.dose-nominal",address);
export const nounTarget=boundedPort<Facet&{complete:boolean},SignedAction>("directive-reference.signed-object",{...address,complete:flag});
export const selectedWithholdingTarget=boundedPort<{extent:"whole"|"selected";selection:"none"|"day"|"visit"},SignedAction>("directive-reference.complete-selector",{extent:roles,selection:oneOf("none","day","visit")});
export const referencePosition=boundedPort<{position:boolean;weekday:boolean;closedWindow:boolean},TimeValue>("directive-reference.position",{position:flag,weekday:flag,closedWindow:flag});
// A suspension endpoint belongs to the signed verb, NOT to the regimen's
// set of dose positions. One registered clock governor selects its actual
// civil point, with or without an overt locative on the clock.
type EndpointOwner={intrinsic:boolean;methodIdentity:string|null};
const endpointOwner={intrinsic:flag,methodIdentity};
export const openWithholdingEnd=boundedPort<EndpointOwner,SignedAction>("directive-reference.endpoint-owner",endpointOwner);
export const signedWithholdingEnd=boundedPort<EndpointOwner,SignedAction>("directive-reference.signed-endpoint",endpointOwner);
const clockEnd=boundedPort<{},TimeValue>("time.local-clock-end",{});
const selectedCivil=boundedPort<{closedWindow:boolean},TimeValue>("directive-reference.original-civil-selector",{closedWindow:flag});
const selectedDays=boundedPort<{},TimeValue>("directive-reference.original-weekday-selector",{});
const priorVisit=boundedPort<{},SignedAction>("directive-reference.prior-visit-selector",{});
const subset=boundedPort<{},CompositionMember>("directive-reference.authored-selector",{});
const target=boundedPort<{},CompositionMember>("directive-reference.actual-dose-object",{});
const implicit=boundedPort<{},CompositionMember>("directive-reference.implicit-dosing-object",{});
const completedReference=boundedPort<{},{readonly member:CompositionMember&{readonly governingGuard:HpsgInstructionConditionDaughter};readonly selective:boolean}>("directive-reference.in-scope-selector",{});
const pending=boundedPort<{plural:boolean},SharedPrescription>("directive-reference.single-antecedent",{plural:flag});
const priorCalendar=boundedPort<{},SignedAction>("directive-reference.complete-initial-calendar",{});
const nextCourse=boundedPort<{},{action:SignedAction;tokens:{start:number;end:number}}>("directive-reference.preposed-calendar",{});
function excludeSelectedDays(p:SharedPrescription,action:SignedAction,span:{start:number;end:number}){
 const apply=(m:CompositionMember)=>attachDatedWithholding(m,{action},span,false);
 return p.realize({apply,unmatched:apply});
}
/** Only an actual selected medication target licenses the stock physical
 * Hold's dosing sense. Preserve its original lemma/occurrence, and don't
 * mutate a shared source frame or replace a caller's own entry. */
export function signedTarget(a:ClinicalAction,target:NonNullable<SignedAction["target"]>):SignedAction{
 const f=preserveSelectedActionOrigin(a.frame,{...a.frame,predicate:{...a.frame.predicate}});
 refineMedicationInstructionWithholdingSense(f,a.definition);
 return {...directiveReading(a,f,f.span.start),frame:f,directive:{...a.directive,frame:f},target:{...target,frame:f}};
}
/** A selected medication-dose noun realizes the intrinsic Withhold argument.
 * The unresolved instruction is not a medicine, nor a reason to look backward
 * over a whole chart for an arbitrary matching nominal or administration. */
export function doseReferenceRules(){return [overtInstructionBoundary,...doseSlotNominalRules,
 deriveUnary({id:"directive-reference.positioned-dose",input:positionedDose,out:doseObject,assign:{extent:literal("selected"),positionOpen:literal(false),wholeDose:literal(false)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 // An intrinsic Withhold can carry its own dose argument. A finite
 // suspension predicate with a physical default has an unsatisfied
 // argument instead: only an actual calendar operand can complete it.
 // The latter cannot assert a hold without a real measured antecedent and
 // a scoped clinical predicate. Taking an object/duration remains separate.
 deriveUnary({id:"directive-reference.incorporated-administration",input:lexicalMeasuredHead,out:nounTarget,
  requires:[is(slot(lexicalMeasuredHead,"courseOperator"),"pause"),is(slot(lexicalMeasuredHead,"use"),"withholding")],
  assign:{extent:literal("whole"),positionOpen:fromLeft("implicitDoseReference"),complete:fromLeft("implicitDoseReference"),wholeDose:literal(true)},selectedInputs:"left",realize:(_f,h)=>{
   const a=initialAction(h.value),frame=a.frame,target={frame,targetComplete:true as const,targetSource:[frame.span],target:{sourceActionRanges:[frame.span]}};
   return signedTarget(a,target);}}),
 ...[true,false].map(wholeDose=>deriveUnary({id:wholeDose?"directive-reference.whole-dose":"directive-reference.unquantified-dose",input:medicationNominal,out:doseObject,
  requires:[wholeDose?is(slot(medicationNominal,"concept"),"medication-dose"):isOneOf(slot(medicationNominal,"concept"),"product","named-product","anaphor")],
  assign:{extent:literal("whole"),positionOpen:literal(true),wholeDose:literal(wholeDose)},selectedInputs:"left",realize:(_f,n)=>({nominal:n.value})})),
 deriveBinary({id:"directive-reference.quantified-dose",left:doseTargetCount,right:medicationNominal,out:doseObject,
  rightRequires:[is(slot(medicationNominal,"concept"),"medication-dose")],assign:{extent:literal("selected"),positionOpen:literal(true),wholeDose:literal(false)},selectedInputs:"both",realize:(_f,q,n)=>{
   const quantifier=q.value.value,original=determined(q.value.source,n.value),source=original.source;
   const argument={...original.argument,text:source.text,span:source.range,normalized:source.text,i18n:original.definition.quantifiedLabels?.[quantifier]};
   return {nominal:{...original,argument},quantifier};
  }}),
 deriveBinary({id:"directive-reference.original-dose-object",left:lexicalMeasuredHead,right:doseObject,out:nounTarget,
  leftRequires:[is(slot(lexicalMeasuredHead,"use"),"withholding")],assign:{extent:fromRight("extent"),positionOpen:fromRight("positionOpen"),complete:literal(true),wholeDose:fromRight("wholeDose")},selectedInputs:"both",
  realize:(_f,h,n)=>{
   const {action,selected}=discharge({action:initialAction(h.value)},n.value.nominal,n.value.nominal.argument.role);
   const frame=action.frame,t={frame,targetComplete:true as const,targetSource:[selected.span!],target:{...(n.value.when?originalDosePosition(n.value.when):{}),...(n.value.quantifier?{quantifier:n.value.quantifier}:{}),sourceActionRanges:[frame.span]}};
   return signedTarget(action,t);
  }}),
 // The original quantity is a constraint on the recipient, never a second
 // drug order. Its full precision and units stay with the signed occurrence.
 deriveBinary({id:"directive-reference.original-quantity",left:lexicalMeasuredHead,right:bareMeasure,out:nounTarget,
  leftRequires:[is(slot(lexicalMeasuredHead,"use"),"withholding")],rightRequires:[is(slot(bareMeasure,"positive"),true),is(slot(bareMeasure,"precision"),"point")],
  assign:{extent:literal("selected"),positionOpen:literal(true),complete:literal(true),wholeDose:literal(false)},selectedInputs:"both",realize:(_f,h,n)=>{
   const a=bindSelectedQuantity({action:initialAction(h.value)},n.value,"withholding"),frame=a.frame,d=n.value.dose!;
   const target={frame,targetComplete:true as const,targetSource:[n.value.argument.span!],
     target:{dose:{value:d.value,unit:d.unit},sourceActionRanges:[frame.span]}};
   return signedTarget(a,target);
  }}),
 deriveBinary({id:"time.until-civil-clock",left:until,right:civilWindowEndpoint,out:clockEnd,
  rightRequires:[is(slot(civilWindowEndpoint,"complete"),true)],assign:{},selectedInputs:"both",realize:(_f,h,c)=>{
   const point=c.value,range={start:h.value.range.start,end:point.range.end},schedule={sourceRanges:[range]};
   return {range,slots:0,schedule,origins:[h.value.first,...point.origins],daughters:point.daughters!.map(d=>({...d,value:schedule,sourceRange:range,argument:{...d.argument,relation:AdviceRelation.Until}}))};}}),
 deriveUnary({id:"directive-reference.intrinsic-endpoint-owner",input:nounTarget,out:openWithholdingEnd,requires:[is(slot(nounTarget,"wholeDose"),true)],
  assign:{intrinsic:literal(true),methodIdentity:literal(null)},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveBinary({id:"directive-reference.select-local-end",left:openWithholdingEnd,right:clockEnd,out:signedWithholdingEnd,
  assign:{intrinsic:fromLeft("intrinsic"),methodIdentity:fromLeft("methodIdentity")},selectedInputs:"both",realize:(_f,h,t)=>{
   const a=withSignedArguments(h.value,t.value),w=a.target!;
   // The time ends the hold; no authored day or onset establishes that
   // all visits at that clock (or every earlier clock on all days) are held.
   return {...a,target:{...w,adviceOnly:true as const,target:{...w.target,durationBounded:true as const}}};
  }}),
 deriveUnary({id:"directive-reference.intrinsic-bounded-warning",input:signedWithholdingEnd,out:subset,requires:[is(slot(signedWithholdingEnd,"intrinsic"),true)],
  assign:{},selectedInputs:"left",realize:(_f,w)=>instructionMember([w.value],w.value.frame.span,[w.value.frame])}),
 deriveUnary({id:"directive-reference.unmodified",input:nounTarget,out:selectedWithholdingTarget,requires:[is(slot(nounTarget,"complete"),true)],assign:{extent:fromLeft("extent"),selection:literal("none")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 // A clock or Event occupies the visit-position valence; a genuine
 // intersective group of weekdays, like one weekday, does not. The Time
 // family proves group vs alternative and original local enclosure.
 ...[civilWindow,incompleteCivilWindow].map(w=>deriveUnary({id:w===civilWindow?"directive-reference.original-clock-window":"directive-reference.incomplete-clock-window",input:w,out:selectedCivil,assign:{closedWindow:literal(w===civilWindow)},selectedInputs:"left",realize:(_f,t)=>t.value})),
 deriveUnary({id:"directive-reference.scalar-clock-selector",input:civilWindowEndpoint,out:selectedCivil,
  requires:[is(slot(civilWindowEndpoint,"complete"),true)],assign:{closedWindow:literal(false)},selectedInputs:"left",realize:(_f,c)=>c.value}),
 deriveUnary({id:"directive-reference.civil-position",input:selectedCivil,out:referencePosition,assign:{position:literal(true),weekday:literal(false),closedWindow:fromLeft("closedWindow")},selectedInputs:"left",realize:(_f,t)=>t.value}),
 // A civil point/window qualifies one actual weekday constituent in either
 // order. Its finite original clock boundaries do not depend on the number
 // of weekdays; neither side need enumerate unrelated Time-mask histories.
 ...[true,false].map(first=>deriveBinary({id:"directive-reference.civil-weekday/"+(first?"clock-first":"day-first"),
  left:first?selectedCivil:selectedDays,right:first?selectedDays:selectedCivil,out:referencePosition,
  assign:{position:literal(true),weekday:literal(true),closedWindow:(first?fromLeft:fromRight)("closedWindow")},selectedInputs:"both",realize:(_f,l,r)=>selectedUnion(l.value,r.value)})),
 deriveUnary({id:"directive-reference.original-position",input:positionalTime,out:referencePosition,
  requires:[isOneOf(slot(positionalTime,"kind"),"clock","event")],assign:{position:fromLeft("position"),weekday:literal(false),closedWindow:literal(false)},selectedInputs:"left",realize:(_f,t)=>t.value}),
 ...[calendarOperands,fencedCalendarOperands].map(days=>deriveUnary({id:days===calendarOperands?"directive-reference.original-weekday":"directive-reference.original-day-set",input:days,out:selectedDays,
  requires:[is(slot(days,"kind"),"weekday")],assign:{},selectedInputs:"left",realize:(_f,t)=>t.value})),
 deriveUnary({id:"directive-reference.weekday-position",input:selectedDays,out:referencePosition,assign:{position:literal(false),weekday:literal(true),closedWindow:literal(false)},selectedInputs:"left",realize:(_f,t)=>t.value}),
 ...([["deictic-day",true,false,"day"],["deictic-visit",true,true,"visit"],["qualified",false,null,"none"]] as const).map(([reading,whole,position,selection])=>
  deriveBinary({id:reading==="deictic-day"?"directive-reference.selected-position":"directive-reference.selected-position/"+reading,left:nounTarget,right:referencePosition,out:selectedWithholdingTarget,
   leftRequires:[is(slot(nounTarget,"wholeDose"),whole)],rightRequires:position===null?undefined:[is(slot(referencePosition,"position"),position)],
   excludes:{left:{positionOpen:false},right:{position:true}},assign:{extent:literal("selected"),selection:literal(selection)},
   selectedInputs:"both",realize:(_f,a,t)=>withSignedArguments(a.value,t.value)})),
 ...([["whole",target],["selected",subset]] as const).map(([extent,out])=>deriveUnary({id:"directive-reference.warning/"+extent,input:selectedWithholdingTarget,out,
   requires:[is(slot(selectedWithholdingTarget,"extent"),extent)],assign:{},selectedInputs:"left",realize:(_f,s)=>instructionMember([s.value],s.value.frame.span,[s.value.frame])})),
 offerNonadministeringMember(target,true),offerNonadministeringMember(subset,true),
 offerNonadministeringMember(qualified,true,[isOneOf(slot(qualified,"role"),"dose-reference","subset-reference")]),...nonadministeringBlocks,
 // The original physical Hold carries only a licensed possible dose target.
 // Its unfilled NP remains open until the opposite branch receives the exact
 // earlier governed medication, never a general standalone instruction.
 deriveUnary({id:"directive-reference.unfilled-dose-object",input:nounTarget,out:implicit,requires:[is(slot(nounTarget,"complete"),false)],
  assign:{},selectedInputs:"left",realize:(_f,s)=>instructionMember([s.value],s.value.frame.span,[s.value.frame])}),
 scopeHolder(implicit,"implicit-dose-reference"),scopeHolder(target,"dose-reference"),scopeHolder(subset,"subset-reference"),
 // An open measured/positioned reference (including an arbitrary-length
 // original Amount) closes at its genuine sentence or enclosure end.
 ...(["dose-reference","subset-reference"] as const).map(role=>deriveUnary({id:"directive-reference.complete/"+role,input:qualified,out:completedReference,
  requires:[is(slot(qualified,"role"),role),...(role==="subset-reference"?[is(slot(qualified,"preposed"),true)]:[])],...(role==="subset-reference"?{fromRegion:clinicalSourceRegion.suffix}:{}),
  assign:{},selectedInputs:"left",realize:(_f,h)=>({member:h.value,selective:role==="subset-reference"})})),
 // A postposed predicate can close before the next independently authored
 // command. A fronted predicate instead scopes its coordinated consequent.
 deriveUnary({id:"directive-reference.postposed-before-next",input:qualified,out:completedReference,fromRegion:instructionExterior.suffix,
  requires:[is(slot(qualified,"role"),"subset-reference"),is(slot(qualified,"preposed"),false)],assign:{},selectedInputs:"left",realize:(_f,h)=>({member:h.value,selective:true})}),
 deriveUnary({id:"directive-reference.single-source-antecedent",input:positiveMeasuredTerm,out:sharedPrescription,
  requires:[is(slot(positiveMeasuredTerm,"qualified"),false),is(slot(positiveMeasuredTerm,"plural"),false)],assign:{plural:literal(false)},selectedInputs:"left",
  realize:(_f,a)=>({realize:r=>{const p=a.value;if(!r)return p;
   const m=p.members[0],restricted=r.apply(m,m.synsem.head.schedule);
   return {...p,members:[restricted??r.unmatched(m)]};}})}),
 deriveUnary({id:"directive-reference.adjacent-unmarked-antecedent",input:sharedPrescription,out:pending,
  assign:{plural:fromLeft("plural")},selectedInputs:"left",realize:(_f,a)=>a.value}),
 deriveBinary({id:"directive-reference.adjacent-antecedent",left:sharedPrescription,right:punctuationPort,out:pending,
  assign:{plural:fromLeft("plural")},selectedInputs:"left",realize:(_f,a)=>a.value}),
 // A whole-dose weekday restriction on one original prescription can
 // subtract its actual days. This witness is never offered by a named
 // product, a particular amount, a clock range or an independent Rx group.
 deriveBinary({id:"directive-reference.withhold-on-selected-days",left:pending,right:selectedWithholdingTarget,out:positiveMeasuredTerm,
  rightRequires:[is(slot(selectedWithholdingTarget,"selection"),"day")],assign:{singularImmediate:literal(false),qualified:literal(true),plural:fromLeft("plural")},
  selectedInputs:"both",realize:(_f,prior,w)=>excludeSelectedDays(prior.value,w.value,{start:w.start,end:w.end})}),
 // Only the deictic whole-dose noun (or an actual incorporated dose) can
 // address the one original prescription without an independently measured
 // unit, procedure or site. A partial clock is an unresolved restriction,
 // never a whole-day exclusion or an independent Time for the drug.
 deriveUnary({id:"directive-reference.deictic-visit",input:selectedWithholdingTarget,out:priorVisit,
  requires:[is(slot(selectedWithholdingTarget,"selection"),"visit")],assign:{},selectedInputs:"left",realize:(_f,w)=>w.value}),
 // A physical Hold with an open Object can refer to the immediately
 // preceding administration. The prior prescription is mandatory: this
 // constituent cannot publish a standalone medical directive or dose.
 deriveBinary({id:"directive-reference.open-object-at-visit",left:nounTarget,right:referencePosition,out:priorVisit,
  leftRequires:[is(slot(nounTarget,"complete"),false),is(slot(nounTarget,"wholeDose"),true)],rightRequires:[is(slot(referencePosition,"position"),true)],
  assign:{},selectedInputs:"both",realize:(_f,h,t)=>withSignedArguments(h.value,t.value)}),
 deriveBinary({id:"directive-reference.withhold-selected-visit",left:pending,right:priorVisit,out:positiveMeasuredTerm,
  leftRequires:[is(slot(pending,"plural"),false)],
  assign:{singularImmediate:literal(false),qualified:literal(true),plural:literal(false)},selectedInputs:"both",realize:(_f,p,w)=>{
   const apply=(m:CompositionMember)=>attachVisitWithholding(m,w.value,{start:w.start,end:w.end});
   return p.value.realize({apply,unmatched:apply});}}),
 // Forward deixis has exactly one complete preceding clause. Its genuine
 // left edge is fixed before crossing the authored sentence delimiter.
 deriveUnary({id:"directive-reference.preposed-calendar-clause",input:selectedWithholdingTarget,out:priorCalendar,fromRegion:clinicalSourceRegion.prefix,
  requires:[is(slot(selectedWithholdingTarget,"selection"),"day")],assign:{},selectedInputs:"left",realize:(_f,w)=>w.value}),
 deriveBinary({id:"directive-reference.forward-calendar",left:priorCalendar,right:hardBoundaryPort,out:nextCourse,
  assign:{},selectedInputs:"left",realize:(_f,w)=>({action:w.value,tokens:{start:w.start,end:w.end}})}),
 deriveBinary({id:"directive-reference.withhold-days-of-following-regimen",left:nextCourse,right:sharedPrescription,out:positiveMeasuredTerm,fromRegion:clinicalSourceRegion.followingSuffix,
  assign:{singularImmediate:literal(false),qualified:literal(true),plural:fromRight("plural")},selectedInputs:"both",
  realize:(_f,w,p)=>excludeSelectedDays(p.value,w.value.action,w.value.tokens)}),
 deriveBinary({id:"directive-reference.bind-selected-dose",left:pending,right:completedReference,out:positiveMeasuredTerm,
  assign:{singularImmediate:literal(false),qualified:literal(true),plural:fromLeft("plural")},selectedInputs:"both",
  realize:(_f,a,b)=>{const {member,selective}=b.value,extent={start:b.start,end:b.end};
   const excluded=member.synsem.valence.instructionWithholding![0].target.excludedWeekdays;
   // The negative remains an authored instruction even if no selectable
   // schedule contains its day. Keep its frame/predicate visible on that
   // prescription without making it an executable condition or new visit.
   const note=(m:CompositionMember)=>({...withBoundWithholding(m,member),tokenSpans:[...m.tokenSpans??[],extent]});
   // Both daughters already share the one selected medication. A plain
   // weekday set can exclude a definitely disjoint alternative, without
   // inventing a clock or transferring the target to an independent order.
   const effect:PrescriptionModifier={unmatched:note,apply:(m,time)=>
    time?.dayOfWeek?.length&&excluded?.length&&!time.dayOfWeek.some(d=>excluded.indexOf(d)>=0)?undefined:
    projectDoseReference(m,member,selective,extent).members[0]};
   return a.value.realize(effect);}})

];}

export function projectDoseReference(prior:CompositionMember,warning:CompositionMember&{readonly governingGuard:HpsgInstructionConditionDaughter},selective:boolean,extent:{start:number;end:number}):CompositionProgram {
   const guard=warning.governingGuard,p=guard.clinicalCondition!;
   const range:TextRange={start:guard.sourceStart,end:guard.sourceEnd};
   const pred=guard.relation===AdviceRelation.Unless?p:{kind:"not" as const,condition:p};
   const held=warning.synsem.valence.instructionWithholding![0],t=held.target;
   const adj=prior.synsem.cont.clinicalAdjunct;
   const m=selective?
     {...prior,synsem:{...prior.synsem,cont:{...prior.synsem.cont,clinicalAdjunct:{...adj,conditionTarget:{...t,condition:pred,allocationUnresolved:true as const},
       withholding:{antecedent:p,frames:[held.frame]},localRanges:[...adj?.localRanges??[],range],evidence:[...adj?.evidence??[],{kind:"condition" as const,rule:"directive-reference.selected-position",ranges:[range]}]}}}}:
     withClinicalPredicate(prior,pred,range);
   const bound=withBoundWithholding(m,warning);
   // A weekday scopes the comparison to a real calendar occurrence. With
   // no day or authored whole amount, a named position alone cannot allocate
   // an arbitrary standing cadence. Keep its original timing provisional
   // rather than publish all of the visits as unconditional.
   const needsScope=selective && t.when?.length && !t.excludedWeekdays?.length && !t.dose && !t.site && !t.timeOfDay?.length;
   const reviewed=needsScope?{...bound,synsem:{...bound.synsem,valence:{...bound.synsem.valence,unresolvedAdministrationScope:"adjacent" as const}}}:bound;
   const combined={...reviewed,tokenSpans:[...prior.tokenSpans??[],extent]};
   return {key:combined.key,members:[combined],links:[]};
}
