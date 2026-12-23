import {originalFact} from "../../original-source";
import {boundedPort,deriveBinary,deriveUnary,oneOf,slot,lexicalVocabulary} from "../../bounded";
import type {CompositionProgram,CompositionMember} from "../../domain";
import type {GrammarFamily} from "../../family";
import {is,type Port} from "../../kernel";
import type {Token} from "../../../parser-state";
import {tokenText} from "../../vocabulary";
import {appendGroup} from "./sequence";
import {isTerminalDelimiter,terminalDelimiters} from "./terminal";

type Sealed = Record<never,never>;
// No hidden clinical owner or list is readable from a completed phrase.
// Families with a complete local course may return that same deferred term.
export const completeCourse = boundedPort<Sealed,CompositionProgram>("program.complete-course",{});
export const completedUtterance = boundedPort<Sealed,CompositionProgram>("program.utterance",{});
const punctuation=lexicalVocabulary<string,Token>([...terminalDelimiters,";"],s=>[s],tokenText<Token>("original"));
export const hardBoundaryPort = boundedPort<{terminal:boolean},Token>("program.stop",{terminal:oneOf(true,false)}, {lexical:punctuation});
const body = boundedPort<Sealed,CompositionProgram>("program.body",{});
const pending = boundedPort<Sealed,{previous:CompositionProgram;marker:Token}>("program.boundary",{});

/** A typed output bridge for any registered family that has already selected
 * a complete clinical member. It may not examine its deferred semantics. */
export function publishMember<I extends object>(input:Port<I,CompositionMember>){
  return deriveUnary({id:"program.publish/"+input.id,input,out:completeCourse,assign:{},
    realize:(_facet,m)=>({key:m.value.key,members:[m.value],links:[]})});
}

export const completionGrammar:GrammarFamily={
  lexicalPorts:[hardBoundaryPort],
  lexicalReceipts:ctx=>{
    const facts=[];
    for(let i=0;i<ctx.limit;i++){
      const token=ctx.tokens[i];
      for(const match of punctuation.at(ctx.tokens,i))facts.push(
        originalFact(ctx,hardBoundaryPort,i,i+1,{terminal:isTerminalDelimiter(match.row)},token,token,0,match));
    }
    return facts;
  },
  phraseRules:[
    // The root spine begins at input start. Its local daughters are available
    // at every true position. Growing histories have no live slots.
    deriveUnary({id:"program.start",input:completeCourse,out:body,atStart:true,assign:{},realize:(_f,p)=>p.value}),
    deriveBinary({id:"program.boundary",left:body,right:hardBoundaryPort,out:pending,assign:{},
      realize:(_f,p,m)=>({previous:p.value,marker:m.value})}),
    deriveBinary({id:"program.independent",left:pending,right:completeCourse,out:body,assign:{},
      realize:(_f,p,g)=>{const {previous,marker}=p.value;return appendGroup(previous,g.value,{kind:"independent",implicit:true,
        sourceRange:{start:marker.sourceStart,end:marker.sourceEnd}},[marker]);}}),
    deriveUnary({id:"program.complete",input:body,out:completedUtterance,assign:{},realize:(_f,p)=>p.value}),
    deriveBinary({id:"program.final-punctuation",left:body,right:hardBoundaryPort,out:completedUtterance,rightRequires:[is(slot(hardBoundaryPort,"terminal"),true)],assign:{},realize:(_f,p)=>p.value})
  ]
};
