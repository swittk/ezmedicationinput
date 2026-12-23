import {boundedPort,deriveBinary,deriveUnary,lexicalFact} from "../../bounded";
import type {CompositionProgram,CompositionMember} from "../../domain";
import type {GrammarFamily} from "../../family";
import type {Port} from "../../kernel";
import {isTerminalDelimiter} from "./terminal";

type Sealed = Record<never,never>;
// No hidden clinical owner or list is readable from a completed phrase.
// Families with a complete local course may return that same deferred term.
export const completeCourse = boundedPort<Sealed,CompositionProgram>("program.complete-course",{});
export const completedUtterance = boundedPort<Sealed,CompositionProgram>("program.utterance",{});
const stop = boundedPort<Sealed,string>("program.stop",{}, {lexical:"unit"});

/** A typed output bridge for any registered family that has already selected
 * a complete clinical member. It may not examine its deferred semantics. */
export function publishMember<I extends object>(input:Port<I,CompositionMember>){
  return deriveUnary({id:"program.publish/"+input.id,input,out:completeCourse,assign:{},
    realize:(_facet,m)=>({key:m.value.key,members:[m.value],links:[]})});
}

export const completionGrammar:GrammarFamily={
  lexicalPorts:[stop],
  lexicalReceipts:ctx=>{
    const facts=[];
    for(let i=0;i<ctx.limit;i++){
      const token=ctx.tokens[i];
      if(isTerminalDelimiter(token.original))facts.push(lexicalFact(stop,i,i+1,{},token,token.original));
    }
    return facts;
  },
  phraseRules:[
    deriveUnary({id:"program.complete",input:completeCourse,out:completedUtterance,assign:{},realize:(_f,p)=>p.value}),
    deriveBinary({id:"program.final-punctuation",left:completeCourse,right:stop,out:completedUtterance,assign:{},realize:(_f,p)=>p.value})
  ]
};
