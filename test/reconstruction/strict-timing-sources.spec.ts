import {originalReceipts} from "../../src/composition/registered-source";
import {expect,it} from "vitest";
import {hasLexicalMapping,compileBoundedGrammar,requireLexicalWork} from "../../src/composition/bounded";
import {certifiedTemporalGrammar,periodPort} from "../../src/composition/grammar/temporal/certified";
import {install} from "../../src/composition/registry";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
function inputs(s:string){const tokens=tokenize(s,{});return {state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]};}
it("every actual temporal source, including its distinct homograph licenses, has the installed original row mapping and a physical fixture",()=>{
 const sources=new Set(certifiedTemporalGrammar.lexicalPorts);
 const seen=new Set<string>();
 for(const text of ["immediately after dinner","the next morning","ในวันถัดไป","until symptoms resolve","from 8–10 pm", "from 8 am to 10 pm","until 20:00","Monday at 8:00 pm","on Monday","in the early morning","before breakfast","twice every 24 hours","2 times q6–8h","BID","only once","for 3 doses","maximum 2 tablets per day","ไม่เกิน 2 ครั้งต่อวัน","in any rolling 24 hours","while awake","on the other days","until dialysis","increase to 3 tablets","for the first week","twice daily (BID)","Timing requires review: BID QID","7 days after the first dose","at the same times thereafter"]){
  const ctx=inputs(text);for(const f of originalReceipts(certifiedTemporalGrammar.lexicalPorts,ctx)){expect(sources.has(f.port)).toBe(true);
   expect(f.mappedReading).toBeTruthy();expect(f.vocabularyMatch).toBeTruthy();expect(hasLexicalMapping(f.port)).toBe(true);seen.add(f.port.id);}
 }
 expect([...sources].map(p=>p.id).filter(id=>!seen.has(id))).toEqual([]);
});
it("cannot substitute a different numeric interval or claim a point reading on a range",()=>{
 // Test the installed original period mapping itself; an unrelated list
 // grammar must not be installed without its enclosure and lexical dependencies.
 const phrase={lexicalPorts:certifiedTemporalGrammar.lexicalPorts.filter(p=>p.id==="time.lexical-period"),phraseRules:certifiedTemporalGrammar.phraseRules.filter(r=>r.id==="time.standing-period")};
 const original=install([phrase],[periodPort])(inputs("q6–8h"));
 expect(original.best(periodPort)?.value.schedule).toMatchObject({period:6,periodMax:8,periodUnit:"h"});
 for(const alter of [f=>({...f,value:{kind:"period",precision:"point"}}),f=>({...f,selectedResult:{value:{schedule:{period:1,periodUnit:"d"}}}})] as ((f:any)=>any)[]){
  const ctx=inputs("q6–8h"),facts=originalReceipts(phrase.lexicalPorts,ctx);
  const bad=facts.map(f=>f.port.id==="time.lexical-period"?alter(f):f);
  const grammar=compileBoundedGrammar(phrase);
  expect(()=>grammar.parse(ctx.limit,bad,[periodPort],ctx.tokens,ctx)).toThrow(/Substituted registered lexical row/);
 }
});

it("every original Time source has bounded real recognition and finite preselection equations, not only output density",()=>{
 const report=requireLexicalWork(certifiedTemporalGrammar);
 expect(report.ports).toHaveLength(certifiedTemporalGrammar.lexicalPorts.length);
 expect(report.ports.every(p=>p.issues.length===0&&p.activeProjectionSteps!>0)).toBe(true);
 expect(report.ports.filter(p=>p.work?.basis==="token-record").map(p=>p.id).sort()).toEqual([
 "clock.range-final-meridiem","time.lexical-period","time.original-abbreviation","time.original-clock","time.original-meridiem-clock","time.original-weekday","time.unit-licensed-hour"]);
 const m=inputs("Take 1 tablet Q6–8h before the evening meal");
 const receipts=originalReceipts(certifiedTemporalGrammar.lexicalPorts,m);
 const clock=receipts.find(f=>f.port.id==="time.lexical-period")!;
 expect(clock.value).toMatchObject({precision:"range"});
 expect(clock.selectedResult?.value).toMatchObject({schedule:{period:6,periodMax:8,periodUnit:"h"}});
 const row=receipts.find(f=>f.port.id==="event.original-relation"&&(f.source as {text:string}).text==="before")!;
 expect((row.source as {text:string;range:{start:number;end:number}}).text).toBe("before");
 expect(row.selectedResult!.value).toMatchObject({relation:"before"});
});
