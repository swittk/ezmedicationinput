import {it,expect} from "vitest";
import {install,families} from "../../src/composition/registry";
import {positiveLocalTerm} from "../../src/composition/grammar/program/completion";
import {boundedPort,deriveUnary,slot} from "../../src/composition/bounded";
import {is} from "../../src/composition/kernel";
import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
import type {CompositionProgram} from "../../src/composition/domain";
import {parseSig,formatSig} from "../../src";
const roles=["single","group","qualified"] as const;
const projections=roles.map(role=>{const out=boundedPort<{},CompositionProgram>("test.tail."+role,{});
 return {out,rule:deriveUnary({id:"test.observe."+role,input:positiveLocalTerm,out,requires:[is(slot(positiveLocalTerm,"tail"),role)],assign:{},selectedInputs:"left",realize:(_f,p)=>p.value})};});
const run=install([...families,{lexicalPorts:[],phraseRules:projections.map(p=>p.rule)}],projections.map(p=>p.out));
function selected(s:string){const tokens=tokenize(s),ctx={tokens,state:new ParserState(s,tokens),limit:tokens.length,dateSpans:[]};
 const c=run(ctx);return roles.filter((_role,i)=>c.at(projections[i].out,0,tokens.length).length);}
it("retains exactly the original qualified positive, never an unconditional reusable antecedent, across local PRN, true IF, product and timing",()=>{
 for(const s of ["If dizzy, take 2 tablets at noon","Take 2 tablets as needed for headache every 6 hours",
  "Mix 1 sachet then drink as needed for pain","Mix 1 sachet then as needed for pain drink","ผสม1 ซอง จากนั้นดื่มเมื่อปวด"]){
   expect(selected(s),s).toEqual(["qualified"]);const c=parseSig(s).meta.canonical.course!;
   for(const locale of ["en","th"] as const){const text=formatSig(c,"long",{locale,realizationMode:"normalized"}).replace(/[.!?]+$/u,"");expect(selected(text),text).toEqual(["qualified"]);}
 }
 expect(selected("Take 2 tablets at noon")).toEqual(["single"]);
 expect(selected("Do not take 3 tablets at noon")).toEqual([]);
 expect(selected("If dizzy, do not take 3 tablets at noon")).toEqual([]);
 expect(selected("Take 1 tablet at noon or take 2 tablets at bedtime")).toEqual(["group"]);
});
