import type {CompositionMember} from "../../domain";
import {is} from "../../kernel";
import {boundedPort,deriveBinary,deriveUnary,slot,fromRight,literal} from "../../bounded";
import {actionSlots,lexicalMeasuredHead} from "../action/certified-ports";
import {freshActionSlots,forwardOpenHead} from "../action/slot-projection";
import {initialAction} from "../action/initial";
import {publishActionMember} from "../action/member";
import {offerInstruction} from "../procedure/certified-sequence";
import {publishMember} from "../program/completion";
import {scopeHolder} from "./scope-attachment";
import {possibility,possibleHead,qualifiedHead} from "./possibility";
const note=boundedPort<{},CompositionMember>("directive-scope.optional-instruction",{});
/** An actual possibility operator selects one original finite Action. Its
 * ordinary valences remain available. A possibility without a quantity is
 * an instruction with local timing, not an executable administration. */
export const modalActionRules=[
 deriveBinary({id:"directive-scope.possible-action",left:possibility,right:lexicalMeasuredHead,out:possibleHead,
  rightRequires:[is(slot(lexicalMeasuredHead,"use"),"medication")],
  assign:{...forwardOpenHead(fromRight),negative:literal("none"),productSlot:literal("neither")},
  selectedInputs:"both",realize:(_f,o,h)=>qualifiedHead(o.value,h.value)}),
 deriveUnary({id:"directive-scope.open-possible-action",input:possibleHead,out:actionSlots,assign:{...freshActionSlots(),possible:literal(true)},selectedInputs:"left",realize:(_f,h)=>initialAction(h.value)}),
 deriveUnary({id:"directive-scope.optional-instruction",input:actionSlots,out:note,
  requires:[is(slot(actionSlots,"possible"),true),is(slot(actionSlots,"selectedAmount"),false)],
  assign:{},selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value,"instruction-only")}),
 scopeHolder(note,"instruction"),offerInstruction(note),publishMember(note)
];
