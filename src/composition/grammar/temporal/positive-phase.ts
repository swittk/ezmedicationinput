import {selectedStep} from "./step-meaning";
export {selectedStep} from "./step-meaning";
import {boundedPort,deriveBinary,oneOf,fromLeft,fromRight,literal,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import {courseBody,noninitialPositive} from "../program/completion";
import {punctuationPort} from "../program/terminal";
import {transition,type Transition} from "./phase-reference";
import {lastProgramMember} from "../program/sequence";
import {occurrenceSource,type CompositionMember,type CompositionProgram} from "../../domain";
import {standingTime} from "./intersection";
import {realizeOwnedTime} from "./owned-time";
/** A closed positive regimen plus authored Then expects a new complete positive
 * regimen. No amount, clock or nominal suffix may stand in for a complete
 * participant, and no earlier sibling is available as a fallback antecedent.
 * This is the same anchored course spine as ordinary independent membership.
 * At most one live yes/no per end, with zero historic offsets in admission. */
export const introducedPredecessor=boundedPort<{tail:"immediate"|"single"|"group"|"qualified"|"nonpositive";link:"overt"|"dependent"}, {previous:CompositionProgram;marker:Transition}>("phase.introduced-predecessor",{tail:oneOf("immediate","single","group","qualified","nonpositive"),link:oneOf("overt","dependent")});
export const positivePhaseRules=[
 deriveBinary({id:"phase.overt-transition",left:courseBody,right:transition,out:introducedPredecessor,atStart:true,
  assign:{tail:fromLeft("tail"),link:literal("overt")},selectedInputs:"both",realize:(_f,p,m)=>({previous:p.value,marker:m.value})}),
 // Punctuation may leave the actual antecedent visible for explicit anaphora.
 // It is NOT itself a phase operator for another independently dosed term.
 deriveBinary({id:"phase.local-reference-boundary",left:courseBody,right:punctuationPort,out:introducedPredecessor,atStart:true,
  assign:{tail:fromLeft("tail"),link:literal("dependent")},selectedInputs:"both",
  realize:(_f,p,m)=>({previous:p.value,marker:{kind:"boundary" as const,key:[m.value],sourceRange:{start:m.value.sourceStart,end:m.value.sourceEnd}}})}),
 // The new phase selects a fresh recurrence but has no authored Amount
 // of its own. Only an overt step with one original physical dose can
 // discharge it. Do not copy prior course, rate, timing, or instructions.
 deriveBinary({id:"phase.inherit-original-dose",left:introducedPredecessor,right:standingTime,out:courseBody,atStart:true,
  leftRequires:[is(slot(introducedPredecessor,"link"),"overt"),isOneOf(slot(introducedPredecessor,"tail"),"single","immediate")],
  rightRequires:[is(slot(standingTime,"cadence"),true)],assign:{tail:literal("single")},selectedInputs:"both",realize:(_f,p,t)=>{
   const {previous,marker}=p.value,prior=lastProgramMember(previous),administration=prior.administration!;
   const m:CompositionMember={key:[administration.quantity,marker],sourceRange:t.value.range,tokenSpans:[{start:t.start,end:t.end}],administration,
    synsem:{head:{dose:administration.quantity,method:prior.synsem.head.method,route:prior.synsem.head.route},valence:{site:prior.synsem.valence.site},cont:{}}};
   const next=realizeOwnedTime(m,t.value,occurrenceSource(administration),"administration");
   return selectedStep(previous,{key:next.key,members:[next],links:[]},marker);
  }}),
 deriveBinary({id:"phase.positive-successor",left:introducedPredecessor,right:noninitialPositive,out:courseBody,atStart:true,
  leftRequires:[is(slot(introducedPredecessor,"link"),"overt"),isOneOf(slot(introducedPredecessor,"tail"),"immediate","single","group","qualified")],
  assign:{tail:fromRight("tail")},selectedInputs:"both",realize:(_f,p,g)=>{
   const {previous,marker}=p.value;
   return selectedStep(previous,g.value,marker);}})
];
