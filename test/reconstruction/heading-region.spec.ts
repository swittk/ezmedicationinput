import {it,expect} from "vitest";
import {chartFor} from "./original-runtime-chart";
import {positiveLocalTerm} from "../../src/composition/grammar/program/completion";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";

const grammar=chartFor();
it.each([
 ["en","After the previous phase: ","Choose one: ","Take 2 tablets at noon"," or ","take 3 tablets at bedtime"],
 ["th","หลังขั้นตอนก่อนหน้า: ","เลือกอย่างใดอย่างหนึ่ง: ","รับประทานครั้งละ 2 เม็ด ตอนเที่ยง"," หรือ ","รับประทานครั้งละ 3 เม็ด ก่อนนอน"]
] as const)("an actual %s choice heading opens its own local group, independent of the preceding governor",(locale,prefix,heading,first,or,last)=>{
 const scan=(head:string,sep:string,lead:string=prefix)=>{const raw=lead+head+first+sep+last,opts={locale},tokens=tokenize(raw,opts),start=tokens.findIndex(t=>t.sourceStart===lead.length);
  expect(start).toBeGreaterThan(0);return grammar({state:new ParserState(raw,tokens),tokens,options:opts,limit:tokens.length,dateSpans:[]}).at(positiveLocalTerm,start,tokens.length);};
 const choices=scan(heading,or).map(g=>g.value.members);
 expect(choices.some(m=>m.length===2&&m[0].administration?.quantity.value===2&&m[1].administration?.quantity.value===3&&!!m[0].choice&&m[0].choice.groupId===m[1].choice?.groupId&&m[0].choice.branchId!==m[1].choice.branchId)).toBe(true);
 expect(scan(heading,locale==="en"?" and ":" และ ").length).toBe(0);
 // The original phase heading itself now opens an ordinary operand. Its
 // overt OR is still a choice; an unrelated interior prefix cannot open one.
 const plain=scan("",or).map(g=>g.value.members);
 expect(plain.some(m=>m.length===2&&m[0].administration?.quantity.value===2&&m[1].administration?.quantity.value===3&&!!m[0].choice&&m[0].choice.groupId===m[1].choice?.groupId&&m[0].choice.branchId!==m[1].choice.branchId)).toBe(true);
 expect(scan("",or,"Zorbix ").length).toBe(0);
});

import {compileRegions,sourceRegion} from "../../src/composition/region";
import {port} from "../../src/composition/kernel";
it("a completed original introducer opens its operand, even at the beginning of a nested box",()=>{
 const hard=port<{}>("region-test.stop",()=>""),box=port<{}>("region-test.pair",()=>""),marker=port<{}>("region-test.lead",()=>"");
 const q=sourceRegion(hard,box).withStartsAfter(marker).prefix,N=15;
 const actual=compileRegions(new Set([q.region]),new Map([[hard,new Int32Array(N+1)]]),new Map([
  [box,[{i:4,j:8}]],[marker,[{i:2,j:4},{i:3,j:4},{i:11,j:12}]]]),N);
 // Two legal surface heads end at the same place. The enclosing original
 // lead still owns its left edge after its first parenthesized operand.
 expect(actual(q,4,10)).toBe(true);expect(actual(q,3,10)).toBe(false);expect(actual(q,2,10)).toBe(false);
 expect(actual(q,12,15)).toBe(true);expect(actual(q,4,15)).toBe(false);
 for(let end=1;end<=N;end++)expect(Array.from({length:end},(_,s)=>s).filter(s=>actual(q,s,end)).length).toBeLessThanOrEqual(1);
});
