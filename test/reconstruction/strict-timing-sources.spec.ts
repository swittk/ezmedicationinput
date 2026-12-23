import {originalReceipts} from "../../src/composition/registered-source";
import {expect,it} from "vitest";
import {hasLexicalMapping,compileBoundedGrammar} from "../../src/composition/bounded";
import {certifiedTemporalGrammar,periodPort} from "../../src/composition/grammar/temporal/certified";
import {measuredActionGrammar} from "../../src/composition/grammar/action/certified";
import {install} from "../../src/composition/registry";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
function inputs(s:string){const tokens=tokenize(s,{});return {state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]};}
it("every actual temporal source, including its distinct homograph licenses, has the installed original row mapping and a physical fixture",()=>{
 const sources=new Set(certifiedTemporalGrammar.lexicalPorts);
 const seen=new Set<string>();
 for(const text of ["Monday at 8:00 pm","on Monday","in the early morning","before breakfast","twice every 24 hours","2 times q6–8h","BID"]){
  const ctx=inputs(text);for(const f of originalReceipts(certifiedTemporalGrammar.lexicalPorts,ctx)){expect(sources.has(f.port)).toBe(true);
   expect(f.mappedReading).toBeTruthy();expect(f.vocabularyMatch).toBeTruthy();expect(hasLexicalMapping(f.port)).toBe(true);seen.add(f.port.id);}
 }
 expect([...sources].map(p=>p.id).filter(id=>!seen.has(id))).toEqual([]);
});
it("cannot substitute a different numeric interval or claim a point reading on a range",()=>{
 const original=install([measuredActionGrammar,certifiedTemporalGrammar],[periodPort])(inputs("q6–8h"));
 expect(original.best(periodPort)?.value.schedule).toMatchObject({period:6,periodMax:8,periodUnit:"h"});
 for(const alter of [f=>({...f,value:{kind:"period",precision:"point"}}),f=>({...f,selectedResult:{value:{schedule:{period:1,periodUnit:"d"}}}})] as ((f:any)=>any)[]){
  const ctx=inputs("q6–8h"),facts=originalReceipts(certifiedTemporalGrammar.lexicalPorts,ctx);
  const bad=facts.map(f=>f.port.id==="time.lexical-period"?alter(f):f);
  const grammar=compileBoundedGrammar(certifiedTemporalGrammar);
  expect(()=>grammar.parse(ctx.limit,bad,[periodPort],ctx.tokens,ctx)).toThrow(/Substituted registered lexical row/);
 }
});
