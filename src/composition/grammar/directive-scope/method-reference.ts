import {boundedPort,deriveUnary,deriveBinary,fromLeft,fromRight,slot,literal} from "../../bounded";
import {agree,is,isOneOf} from "../../kernel";
import type {CompositionMember} from "../../domain";
import {actionSlots,completedOrdinaryAmount,lexicalMeasuredHead,methodIdentity,flag} from "../action/certified-ports";
import {initialAction} from "../action/initial";
import {publishActionMember} from "../action/member";
import {positiveMeasuredTerm} from "../program/completion";
import {punctuationPort} from "../program/terminal";
import {negativeOperator} from "./negative-source";
import {originalSigned,markNegative,type SignedAction} from "./signed-result";
import {instructionMember} from "./publication";
import {guardAttachments,realizeScope,type Governed} from "./scope-attachment";
import {projectDoseReference} from "./dose-reference";
type Method={methodIdentity:string};
const method={methodIdentity},lexical=boundedPort<Method&{standingTimeEligible:boolean;method:boolean},SignedAction>("directive-scope.bare-signed-administration",
 {...method,standingTimeEligible:flag,method:flag});
const ref=boundedPort<Method,CompositionMember>("directive-reference.method-object",method),bound=boundedPort<Method,Governed>("directive-reference.governed-method",method);
const positive=boundedPort<Method,CompositionMember>("directive-reference.measured-method",method),
 ready=boundedPort<Method,CompositionMember>("directive-reference.adjacent-measured-method",method);
const mirror=(side:typeof fromLeft)=>({methodIdentity:side("methodIdentity")});
export const methodReferenceRules=[
 // The ordinary lexical negative is produced once. The same original
 // proof also exposes its Method for the independently optional reference.
 deriveBinary({id:"directive-scope.negative-medication-head",left:negativeOperator,right:lexicalMeasuredHead,out:lexical,
  rightRequires:[is(slot(lexicalMeasuredHead,"use"),"medication"),isOneOf(slot(lexicalMeasuredHead,"negative"),"finite","switchable")],
  assign:{...mirror(fromRight),standingTimeEligible:fromRight("standingTimeEligible"),method:fromRight("method")},
  selectedInputs:"both",realize:(_f,op,h)=>markNegative(op.value,initialAction(h.value))}),
 deriveUnary({id:"directive-scope.signable-lexical-head",input:lexical,out:originalSigned,assign:{
  bareWitness:literal(true),bareMedication:literal(true),standingTimeEligible:fromLeft("standingTimeEligible"),selectedTime:literal(false)},
  selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveUnary({id:"directive-reference.implicit-method-target",input:lexical,out:ref,requires:[is(slot(lexical,"method"),true)],assign:mirror(fromLeft),selectedInputs:"left",
  realize:(_f,x)=>{const s=x.value,frame=s.frame,scoped={...s,target:{frame,targetComplete:true as const,targetSource:[frame.span],target:{sourceActionRanges:[frame.span]}}};
   return instructionMember([scoped],frame.span,[frame]);}}),
 ...guardAttachments(ref,bound,mirror,(_f,m,g)=>realizeScope(m,g,"dose-reference"),"directive-reference.method-condition"),
 deriveUnary({id:"directive-reference.measured-method",input:actionSlots,out:positive,
  requires:[...completedOrdinaryAmount,is(slot(actionSlots,"method"),true)],assign:mirror(fromLeft),selectedInputs:"left",
  realize:(_f,x)=>{const m=publishActionMember(x.value);return {...m,tokenSpans:m.tokenSpans??[{start:x.start,end:x.end}]};}}),
 deriveUnary({id:"directive-reference.contiguous-method",input:positive,out:ready,assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-reference.local-method",left:positive,right:punctuationPort,out:ready,assign:mirror(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-reference.same-licensed-method",left:ready,right:bound,out:positiveMeasuredTerm,
  unify:[agree(slot(ready,"methodIdentity"),slot(bound,"methodIdentity"))],
  assign:{singularImmediate:literal(false),qualified:literal(true),plural:literal(false)},selectedInputs:"both",
  realize:(_f,l,r)=>projectDoseReference(l.value,r.value,false,{start:r.start,end:r.end})})
];
