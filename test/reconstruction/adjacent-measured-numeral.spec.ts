import {it,expect} from "vitest";
import {lexInput} from "../../src/lexer/lex";
it("does not split a numeral between an earlier clinical unit and its own duration unit",()=>{
 for(const text of ["ห้ามรับประทาน 3 เม็ด15 นาทีหลัง08:30","ห้ามรับประทาน 3 เม็ด 15 นาทีหลัง08:30"]){
  const at=text.indexOf("15"),tokens=lexInput(text,{locale:"th"});
  expect(tokens.find(t=>t.sourceStart===at)).toMatchObject({sourceText:"15",sourceEnd:at+2,value:15});
  expect(tokens.filter(t=>t.sourceStart>=at&&t.sourceStart<at+2)).toHaveLength(1);
 }
 const t="3 เม็ด1 5 นาที";expect(lexInput(t,{locale:"th"}).some(x=>x.value===15)).toBe(false);
});
