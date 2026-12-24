import {boundedPort,deriveUnary,deriveBinary,fromLeft,fromRight,slot,literal} from "../../bounded";
import {attachVisitWithholding,disjointStatedDose} from "./dated-withholding";
import {addressedRestriction,guardedRestriction} from "./addressed-restriction";
import {clinicalSourceRegion} from "../program/source-region";
import {anatomicalSelections} from "../anatomy/selection-semantics";
import {originalMedicationSite} from "../action/undosed";
import type {ClinicalAction} from "../action/terms";
import {agree,is,isOneOf} from "../../kernel";
import type {CompositionMember} from "../../domain";
import {actionSlots,selectedAddressLayout,copySelectedAddress,type SelectedAddress,completedOrdinaryAmount,lexicalMeasuredHead,methodIdentity,flag,siteIdentity} from "../action/certified-ports";
import {initialAction} from "../action/initial";
import {publishActionMember} from "../action/member";
import {positiveMeasuredTerm,positiveLocalTerm} from "../program/completion";
import {punctuationPort} from "../program/terminal";
import {negativeOperator} from "./negative-source";
import {originalSigned,markNegative,withSignedActivity,withSignedArguments,type SignedAction} from "./signed-result";
import {instructionMember} from "./publication";
import {guardAttachments,realizeScope,type Governed} from "./scope-attachment";
import {applyPosition} from "./selected-clock-restriction";
import {medicationNominal} from "../action/nominal-theme";
import {openWithholdingEnd,signedWithholdingEnd,referencePosition,projectDoseReference} from "./dose-reference";
type Method={methodIdentity:string|null;prescribedSite:string|null};
const method={methodIdentity,prescribedSite:siteIdentity},located={...method,bare:flag};
type Bearer=Method&{bare:boolean;standingTimeEligible:boolean;method:boolean};
const bearerLayout={...located,standingTimeEligible:flag,method:flag};
const bearer=boundedPort<Bearer,ClinicalAction>("directive-scope.addressable-method",bearerLayout);
const lexical=boundedPort<Bearer,{signed:SignedAction;action:ClinicalAction}>("directive-scope.bare-signed-administration",bearerLayout);
type Ref=Method&{bare:boolean;visit:boolean};
const refLayout={...located,visit:flag};
const ref=boundedPort<Ref,CompositionMember>("directive-reference.method-object",refLayout),bound=boundedPort<Ref,Governed>("directive-reference.governed-method",refLayout);
const visitRef=boundedPort<Method,Governed>("directive-reference.completed-visit-address",method);
const overtDose=boundedPort<Method,SignedAction>("directive-reference.explicit-method-dose",method);
type MeasuredAddress=SelectedAddress&{siteRequired:boolean};
const quantified=boundedPort<MeasuredAddress,SignedAction>("directive-reference.quantified-method",{...selectedAddressLayout,siteRequired:flag});
const positive=boundedPort<Method,CompositionMember>("directive-reference.measured-method",method),
 guardedPositive=boundedPort<Method,CompositionMember>("directive-reference.conditioned-method",method),
 local=boundedPort<Method,CompositionMember>("directive-reference.same-clause-method",method),
 ready=boundedPort<Method,CompositionMember>("directive-reference.adjacent-measured-method",method);
const mirror=(side:typeof fromLeft)=>({methodIdentity:side("methodIdentity"),prescribedSite:side("prescribedSite")});
const transport=(side:typeof fromLeft)=>({...mirror(side),bare:side("bare")});
const copyRef=(side:typeof fromLeft)=>({...transport(side),visit:side("visit")});
const signable=isOneOf(slot(actionSlots,"negative"),"finite","switchable");
export const methodReferenceRules=[
 deriveUnary({id:"directive-scope.unqualified-negative-method-operand",input:lexicalMeasuredHead,out:bearer,
  requires:[is(slot(lexicalMeasuredHead,"use"),"medication"),isOneOf(slot(lexicalMeasuredHead,"negative"),"finite","switchable")],
  assign:{methodIdentity:fromLeft("methodIdentity"),prescribedSite:literal(null),bare:literal(true),standingTimeEligible:fromLeft("standingTimeEligible"),method:fromLeft("method")},
  selectedInputs:"left",realize:(_f,h)=>initialAction(h.value)}),
 // The same method may specify its own anatomical address. Only the
 // original Action whose sole selected complement is Site exposes this
 // stratum: an additional amount, time or qualified context is not erased.
 deriveUnary({id:"directive-scope.located-negative-method-operand",input:actionSlots,out:bearer,
  requires:[...originalMedicationSite,signable,is(slot(actionSlots,"medicationTheme"),"empty"),is(slot(actionSlots,"guard"),"none"),
   ...(["selectedAmount","selectedTime","selectedRuntime","selectedActivity","selectedManner","selectedMaterial","selectedIndication","selectedGuard","explicitRoute"] as const).map(k=>is(slot(actionSlots,k),false))],
  assign:{...mirror(fromLeft),bare:literal(false),standingTimeEligible:fromLeft("standingTimeEligible"),method:fromLeft("method")},selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-scope.negative-medication-head",left:negativeOperator,right:bearer,out:lexical,
  assign:{...transport(fromRight),standingTimeEligible:fromRight("standingTimeEligible"),method:fromRight("method")},selectedInputs:"both",
  realize:(_f,op,h)=>({signed:markNegative(op.value,h.value),action:h.value})}),
 deriveUnary({id:"directive-scope.signable-lexical-head",input:lexical,out:originalSigned,assign:{
  bareWitness:fromLeft("bare"),bareMedication:fromLeft("bare"),selectedActivity:literal(false),standingTimeEligible:fromLeft("standingTimeEligible"),selectedTime:literal(false)},
  selectedInputs:"left",realize:(_f,x)=>x.value.signed}),
 deriveUnary({id:"directive-reference.implicit-method-target",input:lexical,out:ref,requires:[is(slot(lexical,"method"),true)],assign:{...transport(fromLeft),visit:literal(false)},selectedInputs:"left",
  realize:(_f,x)=>{const {signed:s,action}=x.value,frame=s.frame,site=action.site;
   const targetSite=site?{text:site.text,coding:site.coding?.code?{...site.coding,code:site.coding.code}:undefined,i18n:site.i18n,
     administrationTargetCount:site.administrationTargetCount,range:site.range,spatialRelation:site.spatialRelation}:undefined;
   const scoped={...s,target:{frame,targetComplete:true as const,targetSource:[site?.range??frame.span],target:{site:targetSite,sourceActionRanges:[frame.span]}}};
   return instructionMember([scoped],frame.span,[frame]);}}),
 // The actual medication head has already selected its Amount and optional
 // anatomical argument. A modal permission and a physically qualified
 // procedure cannot donate this plain prohibition to an earlier medication.
 deriveBinary({id:"directive-reference.prohibited-measured-method",left:negativeOperator,right:actionSlots,out:quantified,
  leftRequires:[is(slot(negativeOperator,"prohibits"),true)],rightRequires:[...completedOrdinaryAmount,
   is(slot(actionSlots,"negative"),"switchable"),is(slot(actionSlots,"method"),true),is(slot(actionSlots,"directiveMode"),"plain"),
   is(slot(actionSlots,"medicationTheme"),"empty"),...(["selectedTime","selectedManner","selectedIndication","selectedMaterial","selectedPurpose","selectedActivity","selectedRuntime","explicitRoute"] as const).map(k=>is(slot(actionSlots,k),false))],
  assign:{...copySelectedAddress(fromRight),siteRequired:fromRight("selectedSite")},selectedInputs:"both",realize:(_f,op,h)=>{
   const a=h.value,s=markNegative(op.value,a),f=s.frame,dose=a.amount!,site=a.site;
   const originalAmount=a.selectedQuantity?.source.range??dose.actionBinding?.argument.span??f.span;
   const target={...s.target?.target,dose:{value:dose.value,unit:dose.unit,range:dose.range,comparator:dose.comparator},sourceActionRanges:[f.span],
     ...(site?{site:{text:site.text,coding:site.coding?.code?{...site.coding,code:site.coding.code}:undefined,i18n:site.i18n,
        administrationTargetCount:site.administrationTargetCount,range:site.range,spatialRelation:site.spatialRelation}}:{})};
   return {...s,target:{frame:f,targetComplete:true as const,targetSource:[originalAmount,...(site?.range?[site.range]:[])],target}};
  }}),
 deriveBinary({id:"directive-reference.measured-window-address",left:quantified,right:referencePosition,out:addressedRestriction,fromRegion:clinicalSourceRegion.suffix,
  rightRequires:[is(slot(referencePosition,"closedWindow"),true)],assign:{...copySelectedAddress(fromLeft),siteRequired:fromLeft("siteRequired")},selectedInputs:"both",
  realize:(_f,a,t)=>{const w=withSignedArguments(a.value,t.value);return {
   apply:(m,partial,span)=>{if(disjointStatedDose(m,w))return;const result=attachVisitWithholding(m,w,span,partial);return {members:[result],key:result.key,links:[]};},
   unbound:()=>instructionMember([w],w.frame.span,[w.frame])};}}),
 // A negated finite medication verb can select the original whole-dose
 // noun. It retains its genuine Method (not the unrelated sense of Hold).
 deriveBinary({id:"directive-reference.signed-method-selects-dose",left:lexical,right:medicationNominal,out:overtDose,
  leftRequires:[is(slot(lexical,"bare"),true),is(slot(lexical,"method"),true)],rightRequires:[isOneOf(slot(medicationNominal,"concept"),"medication-dose","anaphor","product")],
  assign:mirror(fromLeft),selectedInputs:"both",realize:(_f,l,n)=>{
   const a=withSignedActivity(l.value.signed,n.value),f=a.frame;
   return {...a,target:{frame:f,targetComplete:true as const,targetSource:[n.value.source.range],target:{sourceActionRanges:[f.span]}}};}}),
 // Some original medication Methods already express administering (with
 // or without an incorporated drug noun). No unattested Object is added.
 deriveUnary({id:"directive-reference.implicit-method-end-owner",input:lexical,out:openWithholdingEnd,
  requires:[is(slot(lexical,"bare"),true),is(slot(lexical,"method"),true)],assign:{intrinsic:literal(false),methodIdentity:fromLeft("methodIdentity")},
  selectedInputs:"left",realize:(_f,h)=>{const a=h.value.signed,f=a.frame;return {...a,target:{frame:f,targetComplete:true as const,targetSource:[f.span],target:{sourceActionRanges:[f.span]}}};}}),
 deriveUnary({id:"directive-reference.overt-method-end-owner",input:overtDose,out:openWithholdingEnd,
  assign:{intrinsic:literal(false),methodIdentity:fromLeft("methodIdentity")},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveUnary({id:"directive-reference.method-bounded-warning",input:signedWithholdingEnd,out:ref,requires:[is(slot(signedWithholdingEnd,"intrinsic"),false)],
  assign:{methodIdentity:fromLeft("methodIdentity"),prescribedSite:literal(null),bare:literal(true),visit:literal(true)},selectedInputs:"left",realize:(_f,w)=>instructionMember([w.value],w.value.frame.span,[w.value.frame])}),
 deriveBinary({id:"directive-reference.method-dose-position",left:overtDose,right:referencePosition,out:ref,
  rightRequires:[is(slot(referencePosition,"position"),true)],assign:{...mirror(fromLeft),bare:literal(true),visit:literal(true)},selectedInputs:"both",realize:(_f,a,t)=>{
   const signed=withSignedArguments(a.value,t.value);return instructionMember([signed],signed.frame.span,[signed.frame]);}}),
 ...guardAttachments(ref,bound,copyRef,(_f,m,g)=>realizeScope(m,g,"dose-reference"),"directive-reference.method-condition"),
 deriveUnary({id:"directive-reference.complete-visit-address",input:bound,out:visitRef,fromRegion:clinicalSourceRegion.suffix,requires:[is(slot(bound,"visit"),true)],
  assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveUnary({id:"directive-reference.selected-visit-obligation",input:visitRef,out:addressedRestriction,
  assign:{prescribedSite:fromLeft("prescribedSite"),methodIdentity:fromLeft("methodIdentity"),prescribedUnit:literal(null),siteRequired:literal(false)},selectedInputs:"left",realize:(_f,x)=>guardedRestriction(x.value,true)}),
 deriveUnary({id:"directive-reference.located-method-obligation",input:bound,out:addressedRestriction,fromRegion:clinicalSourceRegion.suffix,requires:[is(slot(bound,"bare"),false)],
  assign:{prescribedSite:fromLeft("prescribedSite"),methodIdentity:fromLeft("methodIdentity"),prescribedUnit:literal(null),siteRequired:literal(true)},selectedInputs:"left",realize:(_f,x)=>guardedRestriction(x.value)}),
 deriveUnary({id:"directive-reference.measured-method",input:actionSlots,out:positive,
  requires:[...completedOrdinaryAmount,is(slot(actionSlots,"method"),true)],assign:mirror(fromLeft),selectedInputs:"left",
  realize:(_f,x)=>{const m=publishActionMember(x.value);return {...m,tokenSpans:m.tokenSpans??[{start:x.start,end:x.end}]};}}),
 // A source-qualified administration does not lose its independently proven
 // Method. A later targeted warning may further constrain the same head,
 // including an already-expressed equivalent clinical restriction.
 ...guardAttachments(positive,guardedPositive,side=>mirror(side),(_f,m,g)=>realizeScope(m,g,"medication"),"directive-reference.already-qualified-antecedent"),
 deriveUnary({id:"directive-reference.conditioned-antecedent",input:guardedPositive,out:local,assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-reference.adjacent-conditioned-antecedent",left:guardedPositive,right:punctuationPort,out:ready,
  rightRequires:[isOneOf(slot(punctuationPort,"kind"),"sentence","semicolon","comma")],assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveUnary({id:"directive-reference.contiguous-method",input:positive,out:local,assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-reference.same-clause-method",left:positive,right:punctuationPort,out:local,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 // The bare anaphor is an immediate singular reference. Addressed references
 // beyond a hard seam use the same obligation across all true conjuncts.
 deriveUnary({id:"directive-reference.unmarked-method-antecedent",input:local,out:ready,assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-reference.local-method",left:positive,right:punctuationPort,out:ready,rightRequires:[isOneOf(slot(punctuationPort,"kind"),"sentence","semicolon")],assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-reference.method-addresses-visit",left:ready,right:visitRef,out:positiveLocalTerm,
  unify:[agree(slot(ready,"methodIdentity"),slot(visitRef,"methodIdentity"))],
  assign:{tail:literal("qualified")},selectedInputs:"both",realize:(_f,m,w)=>applyPosition(m.value,w.value,{start:w.start,end:w.end})}),
 ...(["bare","contains","unresolved"] as const).map(selection=>{const pos=selection==="bare"?ready:local;return deriveBinary({id:"directive-reference.same-licensed-method"+(selection==="bare"?"":"/"+selection),left:pos,right:bound,out:positiveMeasuredTerm,
  rightRequires:[is(slot(bound,"bare"),selection==="bare"),is(slot(bound,"visit"),false)],
  unify:[agree(slot(pos,"methodIdentity"),slot(bound,"methodIdentity"))],
  ...(selection==="bare"?{}:{cover:{table:anatomicalSelections,member:"prescribedSite",selector:"prescribedSite",result:selection}}),
  assign:{singularImmediate:literal(false),qualified:literal(true),plural:literal(false)},selectedInputs:"both",
  realize:(_f,l,r)=>projectDoseReference(l.value,r.value,selection==="unresolved",{start:r.start,end:r.end})});})
];
