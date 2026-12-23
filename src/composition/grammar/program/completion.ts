import {boundedPort,deriveBinary,deriveUnary,slot} from "../../bounded";
import type {CompositionProgram,CompositionMember} from "../../domain";
import type {GrammarFamily} from "../../family";
import {is,type Port} from "../../kernel";
import type {Token} from "../../../parser-state";
import {appendGroup} from "./sequence";
import {hardBoundaryPort,punctuationRules,punctuationSources} from "./terminal";
export {hardBoundaryPort} from "./terminal";

type Sealed = Record<never,never>;
// No hidden clinical owner or list is readable from a completed phrase.
// Families with a complete local course may return that same deferred term.
export const completeCourse = boundedPort<Sealed,CompositionProgram>("program.complete-course",{});
export const positiveMeasuredTerm=boundedPort<Sealed,CompositionProgram>("program.selected-positive-administration",{});
export const completedUtterance = boundedPort<Sealed,CompositionProgram>("program.utterance",{});
const body = boundedPort<Sealed,CompositionProgram>("program.body",{});
const pending = boundedPort<Sealed,{previous:CompositionProgram;marker:Token}>("program.boundary",{});

/** A typed output bridge for any registered family that has already selected
 * a complete clinical member. It may not examine its deferred semantics. */
export function publishMember<I extends object>(input:Port<I,CompositionMember>){
  return deriveUnary({id:"program.publish/"+input.id,input,out:completeCourse,assign:{},
    selectedInputs:"left",realize:(_facet,m)=>({key:m.value.key,members:[m.value],links:[]})});
}

/** This connection is installed by a producer that has positively proved
 * an original measured administration. No late action/row inspection. */
export function publishMeasuredMember<I extends object>(input:Port<I,CompositionMember>){
  return deriveUnary({id:"program.selected-measured/"+input.id,input,out:positiveMeasuredTerm,assign:{},
    selectedInputs:"left",realize:(_facet,m)=>({key:m.value.key,members:[m.value],links:[]})});
}
export const completionGrammar:GrammarFamily={
  lexicalPorts:punctuationSources,
  phraseRules:[...punctuationRules,
    deriveUnary({id:"program.complete-measured",input:positiveMeasuredTerm,out:completeCourse,assign:{},selectedInputs:"left",realize:(_f,m)=>m.value}),
    // The root spine begins at input start. Its local daughters are available
    // at every true position. Growing histories have no live slots.
    deriveUnary({id:"program.start",input:completeCourse,out:body,atStart:true,assign:{},selectedInputs:"left",realize:(_f,p)=>p.value}),
    deriveBinary({id:"program.boundary",left:body,right:hardBoundaryPort,out:pending,assign:{},
      selectedInputs:"both",realize:(_f,p,m)=>({previous:p.value,marker:m.value})}),
    deriveBinary({id:"program.independent",left:pending,right:completeCourse,out:body,assign:{},
      selectedInputs:"both",realize:(_f,p,g)=>{const {previous,marker}=p.value;return appendGroup(previous,g.value,{kind:"independent",implicit:true,
        sourceRange:{start:marker.sourceStart,end:marker.sourceEnd}},[marker]);}}),
    deriveUnary({id:"program.complete",input:body,out:completedUtterance,assign:{},selectedInputs:"left",realize:(_f,p)=>p.value}),
    deriveBinary({id:"program.final-punctuation",left:body,right:hardBoundaryPort,out:completedUtterance,rightRequires:[is(slot(hardBoundaryPort,"kind"),"sentence")],assign:{},selectedInputs:"left",realize:(_f,p)=>p.value})
  ]
};
