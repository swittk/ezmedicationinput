import {it,expect} from "vitest";
import {install,families} from "../../src/composition/registry";
import {positiveLocalTerm} from "../../src/composition/grammar/program/completion";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";

const grammar=install(families);
it.each([
 ["en","After the previous phase: ","Choose one: ","Take 2 tablets at noon"," or ","take 3 tablets at bedtime"],
 ["th","หลังขั้นตอนก่อนหน้า: ","เลือกอย่างใดอย่างหนึ่ง: ","รับประทานครั้งละ 2 เม็ด ตอนเที่ยง"," หรือ ","รับประทานครั้งละ 3 เม็ด ก่อนนอน"]
] as const)("an actual %s choice heading opens its own local group, independent of the preceding governor",(locale,prefix,heading,first,or,last)=>{
 const scan=(head:string,sep:string)=>{const raw=prefix+head+first+sep+last,opts={locale},tokens=tokenize(raw,opts),start=tokens.findIndex(t=>t.sourceStart===prefix.length);
  expect(start).toBeGreaterThan(0);return grammar({state:new ParserState(raw,tokens),tokens,options:opts,limit:tokens.length,dateSpans:[]}).at(positiveLocalTerm,start,tokens.length);};
 const choices=scan(heading,or).map(g=>g.value.members);
 expect(choices.some(m=>m.length===2&&m[0].administration?.quantity.value===2&&m[1].administration?.quantity.value===3&&!!m[0].choice&&m[0].choice.groupId===m[1].choice?.groupId&&m[0].choice.branchId!==m[1].choice.branchId)).toBe(true);
 expect(scan(heading,locale==="en"?" and ":" และ ")).toEqual([]);
 expect(scan("",or)).toEqual([]);
});
