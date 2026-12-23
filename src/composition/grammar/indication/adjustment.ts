import {boundedPort,deriveBinary,deriveUnary,declaredLexical,lexRead,lexicalVocabulary,tokenText,slot,literal} from "../../bounded";
import {is,type Port} from "../../kernel";
import {SYMPTOM_ADJUSTMENT_BASIS_SURFACES} from "../../../hpsg/lexical-classes";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import {AdviceArgumentRole} from "../../../types";
import type {LexToken} from "../../../lexer/token-types";
import type {sourceOccurrence} from "../../original-source";
import {initialAction} from "../action/initial";
import {forwardOpenHead} from "../action/slot-projection";
import type {ClinicalAction} from "../action/terms";
import {lexicalMeasuredHead,openHeadLayout,actionSlots,type HeadFacet} from "../action/certified-ports";
import {clinicalFindingPort} from "../finding";
import type {Indication} from "./meaning";
type Physical=ReturnType<typeof sourceOccurrence>;
// Unlike an independent temporal/positional adverb, this basis must take a
// genuine selected clinical finding. No later dose tokens belong to it.
const surfaces=lexicalVocabulary(SYMPTOM_ADJUSTMENT_BASIS_SURFACES,v=>v,tokenText<LexToken>("lower"));
export const adjustmentBasis=boundedPort<{},Physical>("indication.original-adjustment-basis",{},declaredLexical(surfaces,{},lexRead("source"),{source:"occurrence"}));
const qualified=boundedPort<{},Indication>("indication.adjustment-finding",{});
type Original=Omit<HeadFacet,"adjustment"|"courseOperator">;
const adjusted=boundedPort<Original,{action:ClinicalAction;need:Indication}>("indication.authored-change",openHeadLayout);
export function adjustIndication(out:Port<{},Indication>){return [
 deriveBinary({id:"indication.adjustment-basis",left:adjustmentBasis,right:clinicalFindingPort,out:qualified,assign:{},selectedInputs:"both",
   realize:(_f,l,r)=>({range:{start:l.value.range.start,end:r.value.range.end},finding:r.value})}),
 deriveUnary({id:"indication.adjustment-modifier",input:qualified,out,assign:{},selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"indication.authored-adjustment",left:lexicalMeasuredHead,right:qualified,out:adjusted,leftRequires:[is(slot(lexicalMeasuredHead,"adjustment"),true),is(slot(lexicalMeasuredHead,"use"),"none"),
    is(slot(lexicalMeasuredHead,"productSlot"),"neither"),is(slot(lexicalMeasuredHead,"negative"),"finite")],
   assign:{...forwardOpenHead(),use:literal("none"),productSlot:literal("neither"),negative:literal("finite")},selectedInputs:"both",realize:(_f,l,r)=>{
    const h=l.value,i=r.value,span={start:h.source.range.start,end:i.range.end};
    const frame=preserveSelectedActionOrigin(h.frame,{...h.frame,span,sourceText:h.source.input.slice(span.start,span.end),
      args:[...h.frame.args,{...i.finding!.argument,role:AdviceArgumentRole.Object}]});
    const directive={...h.directive,frame};
    return {action:{...initialAction(h),frame,directive},need:{...i,range:span,adjustment:directive}};
   }}),
 deriveUnary({id:"indication.selected-adjustment",input:adjusted,out,assign:{},selectedInputs:"left",realize:(_f,x)=>x.value.need}),
 // Exactly the same selected nonmedication action is also legal on its own
 // and can be signed or explicitly sequenced without claiming a dose.
 deriveUnary({id:"indication.adjustment-action",input:adjusted,out:actionSlots,assign:{...forwardOpenHead(),
   selectedIndication:literal(false),selectedTime:literal(false),targetCountEligible:literal(false),selectedSite:literal(false),selectedAmount:literal(false),explicitRoute:literal(false),basis:literal("none")},
   selectedInputs:"left",realize:(_f,x)=>x.value.action})
];}
