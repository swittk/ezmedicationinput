import {boundedPort,deriveUnary,deriveBinary,fromLeft,fromRight,slot,literal} from "../../bounded";
import {addressedRestriction,guardedRestriction} from "./addressed-restriction";
import {clinicalSourceRegion} from "../program/source-region";
import {anatomicalSelections} from "../anatomy/selection-semantics";
import {originalMedicationSite} from "../action/undosed";
import type {ClinicalAction} from "../action/terms";
import {agree,is,isOneOf} from "../../kernel";
import type {CompositionMember} from "../../domain";
import {actionSlots,completedOrdinaryAmount,lexicalMeasuredHead,methodIdentity,flag,siteIdentity} from "../action/certified-ports";
import {initialAction} from "../action/initial";
import {publishActionMember} from "../action/member";
import {positiveMeasuredTerm} from "../program/completion";
import {punctuationPort} from "../program/terminal";
import {negativeOperator} from "./negative-source";
import {originalSigned,markNegative,type SignedAction} from "./signed-result";
import {instructionMember} from "./publication";
import {guardAttachments,realizeScope,type Governed} from "./scope-attachment";
import {projectDoseReference} from "./dose-reference";
type Method={methodIdentity:string|null;prescribedSite:string|null};
const method={methodIdentity,prescribedSite:siteIdentity},located={...method,bare:flag};
type Bearer=Method&{bare:boolean;standingTimeEligible:boolean;method:boolean};
const bearerLayout={...located,standingTimeEligible:flag,method:flag};
const bearer=boundedPort<Bearer,ClinicalAction>("directive-scope.addressable-method",bearerLayout);
const lexical=boundedPort<Bearer,{signed:SignedAction;action:ClinicalAction}>("directive-scope.bare-signed-administration",bearerLayout);
const ref=boundedPort<Method&{bare:boolean},CompositionMember>("directive-reference.method-object",located),bound=boundedPort<Method&{bare:boolean},Governed>("directive-reference.governed-method",located);
const positive=boundedPort<Method,CompositionMember>("directive-reference.measured-method",method),
 local=boundedPort<Method,CompositionMember>("directive-reference.same-clause-method",method),
 ready=boundedPort<Method,CompositionMember>("directive-reference.adjacent-measured-method",method);
const mirror=(side:typeof fromLeft)=>({methodIdentity:side("methodIdentity"),prescribedSite:side("prescribedSite")});
const transport=(side:typeof fromLeft)=>({...mirror(side),bare:side("bare")});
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
   ...(["selectedAmount","selectedTime","selectedRuntime","selectedActivity","selectedManner","selectedMaterial","selectedIndication","explicitRoute"] as const).map(k=>is(slot(actionSlots,k),false))],
  assign:{...mirror(fromLeft),bare:literal(false),standingTimeEligible:fromLeft("standingTimeEligible"),method:fromLeft("method")},selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-scope.negative-medication-head",left:negativeOperator,right:bearer,out:lexical,
  assign:{...transport(fromRight),standingTimeEligible:fromRight("standingTimeEligible"),method:fromRight("method")},selectedInputs:"both",
  realize:(_f,op,h)=>({signed:markNegative(op.value,h.value),action:h.value})}),
 deriveUnary({id:"directive-scope.signable-lexical-head",input:lexical,out:originalSigned,assign:{
  bareWitness:fromLeft("bare"),bareMedication:fromLeft("bare"),localActivityEligible:fromLeft("standingTimeEligible"),standingTimeEligible:fromLeft("standingTimeEligible"),selectedTime:literal(false)},
  selectedInputs:"left",realize:(_f,x)=>x.value.signed}),
 deriveUnary({id:"directive-reference.implicit-method-target",input:lexical,out:ref,requires:[is(slot(lexical,"method"),true)],assign:transport(fromLeft),selectedInputs:"left",
  realize:(_f,x)=>{const {signed:s,action}=x.value,frame=s.frame,site=action.site;
   const targetSite=site?{text:site.text,coding:site.coding?.code?{...site.coding,code:site.coding.code}:undefined,i18n:site.i18n,
     administrationTargetCount:site.administrationTargetCount,range:site.range,spatialRelation:site.spatialRelation}:undefined;
   const scoped={...s,target:{frame,targetComplete:true as const,targetSource:[site?.range??frame.span],target:{site:targetSite,sourceActionRanges:[frame.span]}}};
   return instructionMember([scoped],frame.span,[frame]);}}),
 ...guardAttachments(ref,bound,transport,(_f,m,g)=>realizeScope(m,g,"dose-reference"),"directive-reference.method-condition"),
 deriveUnary({id:"directive-reference.located-method-obligation",input:bound,out:addressedRestriction,fromRegion:clinicalSourceRegion.suffix,requires:[is(slot(bound,"bare"),false)],
  assign:{prescribedSite:fromLeft("prescribedSite"),methodIdentity:fromLeft("methodIdentity"),prescribedUnit:literal(null)},selectedInputs:"left",realize:(_f,x)=>guardedRestriction(x.value)}),
 deriveUnary({id:"directive-reference.measured-method",input:actionSlots,out:positive,
  requires:[...completedOrdinaryAmount,is(slot(actionSlots,"method"),true)],assign:mirror(fromLeft),selectedInputs:"left",
  realize:(_f,x)=>{const m=publishActionMember(x.value);return {...m,tokenSpans:m.tokenSpans??[{start:x.start,end:x.end}]};}}),
 deriveUnary({id:"directive-reference.contiguous-method",input:positive,out:local,assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-reference.same-clause-method",left:positive,right:punctuationPort,out:local,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 // The bare anaphor is an immediate singular reference. Addressed references
 // beyond a hard seam use the same obligation across all true conjuncts.
 deriveUnary({id:"directive-reference.unmarked-method-antecedent",input:local,out:ready,assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-reference.local-method",left:positive,right:punctuationPort,out:ready,rightRequires:[isOneOf(slot(punctuationPort,"kind"),"sentence","semicolon")],assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 ...(["bare","contains","unresolved"] as const).map(selection=>{const pos=selection==="bare"?ready:local;return deriveBinary({id:"directive-reference.same-licensed-method"+(selection==="bare"?"":"/"+selection),left:pos,right:bound,out:positiveMeasuredTerm,
  rightRequires:[is(slot(bound,"bare"),selection==="bare")],
  unify:[agree(slot(pos,"methodIdentity"),slot(bound,"methodIdentity"))],
  ...(selection==="bare"?{}:{cover:{table:anatomicalSelections,member:"prescribedSite",selector:"prescribedSite",result:selection}}),
  assign:{singularImmediate:literal(false),qualified:literal(true),plural:literal(false)},selectedInputs:"both",
  realize:(_f,l,r)=>projectDoseReference(l.value,r.value,selection==="unresolved",{start:r.start,end:r.end})});})
];
