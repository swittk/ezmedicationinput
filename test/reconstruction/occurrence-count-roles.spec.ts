import {expect,it} from "vitest";
import {boundedPort,deriveUnary,oneOf,literal,slot} from "../../src/composition/bounded";
import {is} from "../../src/composition/kernel";
import {families,install} from "../../src/composition/registry";
import {occurrenceCount} from "../../src/composition/grammar/quantity/occurrence-count";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
// This witness is only an integrally classified count. No administration,
// anatomical site, or default drug unit can be created by this fixture.
const classified=boundedPort<{noun:true},number>("fixture.classified-count",{noun:oneOf(true)});
const witness=deriveUnary({id:"fixture.classified-occurrences",input:occurrenceCount,out:classified,
 requires:[is(slot(occurrenceCount,"precision"),"point"),is(slot(occurrenceCount,"countNoun"),true)],
 assign:{noun:literal(true)},selectedInputs:"left",realize:(_f,n)=>n.value.n});
const read=install([...families,{lexicalPorts:[],phraseRules:[witness]}],[classified,occurrenceCount]);
function test(s:string,locale:string){const opts={locale},t=tokenize(s,opts);return read.withSourceCertificate({tokens:t,limit:t.length,state:new ParserState(s,t),options:opts});}
it.each([["2 times","en",2],["3 times","en",3],["2 ครั้ง","th",2]] as const)("retains both original daughters of a classified integral numeral: %s",(s,l,n)=>{
 const r=test(s,l),q=r.best(classified);expect(q?.value).toBe(n);expect(r.sourceCertificate?.supported).toBe(true);
 const p=r.best(occurrenceCount)?.proof;expect(p?.kind).toBe("binary");if(p?.kind==="binary"){expect(p.left.start).toBe(0);expect(p.left.end).toBe(p.right.start);expect(p.right.end).toBe(2);}
});
it.each([["twice","en"],["2 x","en"],["2.5 times","en"],["0 times","en"],["2-3 times","en"],["2 tablets","en"]])("does not license a classified scalar from %s",(s,l)=>{
 expect(test(s,l).best(classified)).toBeUndefined();
});
