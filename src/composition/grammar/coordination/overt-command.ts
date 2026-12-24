import {boundedPort,deriveUnary,deriveBinary,fromLeft,oneOf,slot} from "../../bounded";
import type {ControlMarker} from "../../domain";
import {is,isOneOf} from "../../kernel";
import {lexicalMeasuredHead} from "../action/certified-ports";
import {connectivePort,originalSuccessor} from "../program/markers";
import {punctuationPort} from "../program/terminal";
import {clinicalSourceRegion} from "../program/source-region";
// A selected operator immediately followed by a genuine, medication-licensed
// original head can provide local exterior evidence. Only normal clinical
// composition can supply its recipient, complete an arm or authorize a dose.
export const overtNextMedicationPort=boundedPort<{},undefined>("coordinate.overt-next-medication",{});
export const overtNextMedication=deriveBinary({id:"coordinate.overt-medication-boundary",left:connectivePort,right:lexicalMeasuredHead,out:overtNextMedicationPort,
 rightRequires:[is(slot(lexicalMeasuredHead,"use"),"medication")],assign:{},selectedInputs:"none",realize:()=>undefined});
// Both a bare original sequence opener and its punctuated spelling delimit
// the preceding constituent. They neither select a medication nor complete
// the following clause. Postposed "afterwards" does not open a clause.
export const punctuatedSuccessor=boundedPort<{punctuation:"comma"|"semicolon"|"sentence"},ControlMarker>("coordinate.punctuated-sequence-onset",{punctuation:oneOf("comma","semicolon","sentence")});
export const punctuatedSequenceBoundary=deriveBinary({id:"connective.punctuated-sequence-onset",left:punctuationPort,right:originalSuccessor,out:punctuatedSuccessor,
 leftRequires:[isOneOf(slot(punctuationPort,"kind"),"semicolon","comma","sentence")],assign:{punctuation:fromLeft("kind")},selectedInputs:"both",
 realize:(_f,p,c)=>({...c.value,sourceRange:{start:p.value.sourceStart,end:c.value.sourceRange.end},key:[p.value,c.value]})});
// A local directive can finish immediately before another overt finite
// command. This is an exterior source witness only: a bare predicate cannot
// complete the following instruction, nor donate its missing arguments.
const nextInstruction=boundedPort<{},undefined>("coordinate.overt-next-instruction",{});
export const overtInstructionBoundary=deriveBinary({id:"coordinate.overt-instruction-boundary",left:connectivePort,right:lexicalMeasuredHead,out:nextInstruction,
 leftRequires:[isOneOf(slot(connectivePort,"kind"),"and","then")],rightRequires:[isOneOf(slot(lexicalMeasuredHead,"negative"),"finite","switchable","intrinsic")],
 assign:{},selectedInputs:"none",realize:()=>undefined});
export const instructionExterior=clinicalSourceRegion.withEnds(nextInstruction);
// A genuine withholding predicate can begin a following target instruction.
// A cue (with or without its punctuation) never certifies a reference or dose.
export const originalConditionalBoundary=boundedPort<{},undefined>("coordinate.original-condition-boundary",{});
const withholding=boundedPort<{},undefined>("directive-reference.exterior-head",{}),withholdingBoundary=boundedPort<{},undefined>("directive-reference.exterior-mark",{});
export const overtWithholdingRules=[deriveUnary({id:"directive-reference.exterior-head",input:lexicalMeasuredHead,out:withholding,requires:[is(slot(lexicalMeasuredHead,"use"),"withholding")],assign:{},selectedInputs:"none",realize:()=>undefined}),
 deriveUnary({id:"directive-reference.unmarked-source",input:withholding,out:withholdingBoundary,assign:{},selectedInputs:"none",realize:()=>undefined}),
 deriveBinary({id:"directive-reference.punctuated-source",left:punctuationPort,right:withholding,out:withholdingBoundary,assign:{},selectedInputs:"none",realize:()=>undefined})];
export const overtCommandRegion=clinicalSourceRegion.withEnds(overtNextMedicationPort,withholdingBoundary,originalConditionalBoundary,originalSuccessor,punctuatedSuccessor);
