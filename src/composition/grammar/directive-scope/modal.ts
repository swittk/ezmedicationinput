import type {CompositionMember} from "../../domain";
import {is,isOneOf} from "../../kernel";
import {boundedPort,deriveBinary,deriveUnary,slot,fromRight,fromLeft,literal} from "../../bounded";
import {actionSlots,lexicalMeasuredHead} from "../action/certified-ports";
import {freshActionSlots,forwardOpenHead} from "../action/slot-projection";
import {initialAction} from "../action/initial";
import {publishActionMember} from "../action/member";
import {offerInstruction} from "../procedure/certified-sequence";
import {publishMember} from "../program/completion";
import {scopeHolder} from "./scope-attachment";
import {permissionOperator,modalOperator,possibility,finiteModalHead,qualifiedHead,modalFrame} from "./possibility";
import {selectedWithholdingTarget} from "./dose-reference";
import {instructionMember} from "./publication";
const note=boundedPort<{},CompositionMember>("directive-scope.modal-instruction",{});
/** Permission, recommendation and obligation select the same finite Action.
 * Its ordinary valences remain available; without a quantity its timing
 * remains a local instruction, not an executable administration. */
export const modalActionRules=[
 permissionOperator,
 deriveBinary({id:"directive-scope.modal-action",left:modalOperator,right:lexicalMeasuredHead,out:finiteModalHead,
  rightRequires:[is(slot(lexicalMeasuredHead,"use"),"medication")],
  assign:{...forwardOpenHead(fromRight),mode:fromLeft("mode"),negative:literal("none"),productSlot:literal("neither")},
  selectedInputs:"both",realize:(_f,o,h)=>qualifiedHead(o.value,h.value)}),
 deriveUnary({id:"directive-scope.open-modal-action",input:finiteModalHead,out:actionSlots,assign:{...freshActionSlots(),directiveMode:fromLeft("mode")},selectedInputs:"left",realize:(_f,h)=>initialAction(h.value)}),
 deriveUnary({id:"directive-scope.modal-instruction",input:actionSlots,out:note,
  requires:[isOneOf(slot(actionSlots,"directiveMode"),"permission","direction"),is(slot(actionSlots,"selectedAmount"),false)],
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
