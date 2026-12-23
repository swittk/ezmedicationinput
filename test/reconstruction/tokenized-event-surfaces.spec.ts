import {it,expect} from "vitest";
import {lexInput} from "../../src/lexer/lex";
it("expands each original event surface in order without repeatedly slicing the entire remaining list",()=>{
 for(const n of [8,32,128,512]){
  const words=Array.from({length:n},(_,i)=>i%2?"evening":"morning"),raw=words.join("/");
  const original=String.prototype.slice;
  let inspected=0,rows:ReturnType<typeof lexInput>;
  String.prototype.slice=function(start?:number,end?:number){const s=original.call(this,start,end);inspected+=s.length;return s;};
  try{rows=lexInput(raw);}finally{String.prototype.slice=original;}
  expect(inspected).toBeLessThan(10*raw.length);
  expect(rows!).toHaveLength(n*2-1);
  for(let k=0;k<rows!.length;k++){const t=rows![k];expect(t.sourceText).toBe(raw.slice(t.sourceStart,t.sourceEnd));if(!(k%2)){expect(t.original).toBe(words[k/2]);expect(t.compactEventCoordination).toBe(true);}}
 }
});
