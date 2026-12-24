import {expect,it} from "vitest";
import {chartFor} from "./original-runtime-chart";
import {classified,countWitness,counted,notCounted} from "./classified-count-witness";
import {occurrenceCount} from "../../src/composition/grammar/quantity/occurrence-count";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const read=chartFor([classified,occurrenceCount],[countWitness]);
function test(s:string,locale:string){const opts={locale},t=tokenize(s,opts);return read({tokens:t,limit:t.length,state:new ParserState(s,t),options:opts});}
it.each(counted)("retains both original daughters of a classified integral numeral: %s",(s,l,n)=>{
 const r=test(s,l),q=r.best(classified);expect(q?.value).toBe(n);
 const p=r.best(occurrenceCount)?.proof;expect(p?.kind).toBe("binary");if(p?.kind==="binary"){expect(p.left.start).toBe(0);expect(p.left.end).toBe(p.right.start);expect(p.right.end).toBe(2);}
});
it.each(notCounted)("does not license a classified scalar from %s",(s,l)=>{
 expect(test(s,l).best(classified)).toBeUndefined();
});
