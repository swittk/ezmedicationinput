import {expect,it} from "vitest";
import {chartFor} from "./original-runtime-chart";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import {parseSig,importCanonicalCourse} from "../../src";
it("adds the original individually measured ingredients without another administration or a list-length cutoff",()=>{
 const recognize=chartFor([completedUtterance]);let prevN=0,prevAttempts=0;
 for(const n of [2,4,8,16,32,64,128]){
  const list=Array.from({length:n},(_,i)=>String(i+5)+" mg").join(" + "),source="Take 1 tablet of "+list+" twice daily.",tokens=tokenize(source);
  const chart=recognize({tokens,limit:tokens.length,state:new ParserState(source,tokens)});
  expect(chart.best(completedUtterance)).toBeDefined();
  if(prevN)expect(chart.metrics.binaryAttempts-prevAttempts).toBeLessThanOrEqual(5*(n-prevN));
  prevN=n;prevAttempts=chart.metrics.binaryAttempts;
  const rows=importCanonicalCourse(parseSig(source).fhirNext).stages.flatMap(s=>s.administrations);
  expect(rows.flatMap(r=>r.amounts??[]).map(a=>a.quantity)).toMatchObject([{value:1,unit:"tab"}]);
  expect(rows.flatMap(r=>r.additionalInstructions??[]).filter(i=>i.coding?.some(c=>c.code==="product-strength")).map(i=>i.text)).toEqual(["Product strength "+list]);
 }
});
