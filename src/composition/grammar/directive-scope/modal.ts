import type {CompositionMember} from "../../domain";
import {is,isOneOf} from "../../kernel";
import {boundedPort,deriveBinary,deriveUnary,slot,fromRight,fromLeft,literal} from "../../bounded";
import {actionSlots,lexicalMeasuredHead,valenceHead} from "../action/certified-ports";
import {forwardValenceHead} from "../action/slot-projection";
import {publishActionMember} from "../action/member";
import {offerInstruction} from "../procedure/certified-sequence";
import {publishMember} from "../program/completion";
import {scopeHolder} from "./scope-attachment";
import {permissionOperator,selectedModalRules,selectedModal,directiveAddressee,addressedHead,possibility,qualifiedHead,modalFrame} from "./possibility";
import {selectedWithholdingTarget} from "./dose-reference";
import {instructionMember} from "./publication";
const note=boundedPort<{},CompositionMember>("directive-scope.modal-instruction",{});
/** Permission, recommendation and obligation select the same finite Action.
 * Its ordinary valences remain available; without a quantity its timing
 * remains a local instruction, not an executable administration. */
export const modalActionRules=[
 ...selectedModalRules,permissionOperator,
 deriveBinary({id:"directive-scope.addressed-action",left:directiveAddressee,right:lexicalMeasuredHead,out:valenceHead,
  rightRequires:[is(slot(lexicalMeasuredHead,"acceptsModal"),true)],
  assign:{...forwardValenceHead(fromRight),directiveMode:literal("plain")},selectedInputs:"both",realize:(_f,p,h)=>addressedHead(p.value,h.value)}),
 deriveBinary({id:"directive-scope.modal-action",left:selectedModal,right:lexicalMeasuredHead,out:valenceHead,
  rightRequires:[is(slot(lexicalMeasuredHead,"acceptsModal"),true)],
  assign:{...forwardValenceHead(fromRight),directiveMode:fromLeft("mode"),negative:literal("none"),productSlot:literal("neither")},
  selectedInputs:"both",realize:(_f,o,h)=>qualifiedHead(o.value,h.value)}),
 deriveUnary({id:"directive-scope.modal-instruction",input:actionSlots,out:note,
  requires:[is(slot(actionSlots,"use"),"medication"),isOneOf(slot(actionSlots,"directiveMode"),"permission","direction"),is(slot(actionSlots,"selectedAmount"),false)],
  assign:{},selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value,"instruction-only")}),
 // A permission to withhold has a real medication target, but is not
 // an instruction to cancel doses. It offers an independently governed
 // advice member, never the mandatory-withhold reference port.
 deriveBinary({id:"directive-scope.permitted-withholding",left:possibility,right:selectedWithholdingTarget,out:note,assign:{},
  selectedInputs:"both",realize:(_f,o,t)=>{
   const original=t.value,frame=modalFrame(o.value,original.frame);
   const a={...original,frame,start:frame.span.start,directive:{...original.directive,frame},
    target:original.target&&{...original.target,frame}};
   return instructionMember([a],frame.span,[o.value.source,original.frame]);
  }}),
 scopeHolder(note,"instruction"),offerInstruction(note),publishMember(note)
];
