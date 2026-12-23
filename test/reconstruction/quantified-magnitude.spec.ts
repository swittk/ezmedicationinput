import {it,expect} from "vitest";
import {compileBoundedGrammar,requireLexicalWork} from "../../src/composition/bounded";
import {originalReceipts} from "../../src/composition/registered-source";
import {magnitude,magnitudeGrammar} from "../../src/composition/grammar/quantity/magnitude";
import {measurementGrammar} from "../../src/composition/grammar/quantity/measurement";
import {unitGrammar} from "../../src/composition/grammar/quantity/unit";
import {bareMeasure} from "../../src/composition/grammar/action/certified-ports";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const grammar={lexicalPorts:[...magnitudeGrammar.lexicalPorts,...measurementGrammar.lexicalPorts,...unitGrammar.lexicalPorts],phraseRules:[...magnitudeGrammar.phraseRules,...measurementGrammar.phraseRules,...unitGrammar.phraseRules]};
const g=compileBoundedGrammar(grammar);
function reading(text:string){
 const tokens=tokenize(text),ctx={tokens,limit:tokens.length,state:new ParserState(text,tokens),dateSpans:[]};
 const c=g.parse(tokens.length,originalReceipts(grammar.lexicalPorts,ctx),[bareMeasure,magnitude],tokens,ctx);
 return {t:tokens,n:c.best(magnitude)?.value,q:c.best(bareMeasure)?.value,c};
}
it("only checks authentic number, unit and morphology sources; no opaque full amount recognizer",()=>{
 expect(g.certificate.supported).toBe(true);expect(requireLexicalWork(grammar).ports.map(p=>p.work?.basis)).toContain("indexed-token-run");
});
it.each([["2 tablets",2,"tab"],["two and a half tablets",2.5,"tab"],["three quarters of a tablet",0.75,"tab"],["1/2 tablet",0.5,"tab"],
 ["two million units",2e6,"U"],["0.5 mL",0.5,"mL"],["1 mg.",1,"mg"],["600 มก.",600,"mg"],["1 of a the whole entire full tablet",1,"tab"]] as const)("preserves the full real quantity daughter %s",(s,n,unit)=>{
 const {q,t}=reading(s);expect(q?.source.text).toBe(s);expect(q?.source.first).toBe(t[0]);expect(q?.source.last).toBe(t[t.length-1]);
 expect(q?.dose).toMatchObject({value:n,unit});expect(q?.argument.quantity).toBe(q?.dose);
});
it("keeps ordinary and licensed dotted endings, but never strips sentence stops into a tablet",()=>{
 const {c,t}=reading("600 mg.");expect(c.at(bareMeasure,0,t.length-1)[0].value.dose).toMatchObject({value:600,unit:"mg"});
 expect(reading("1 tablet.").q).toBeUndefined();expect(reading("2 unknown").q).toBeUndefined();
});
it("keeps original numeric ranges and does not invent a descending or malformed fraction",()=>{
 expect(reading("1–2 drops").q?.dose).toMatchObject({range:{low:1,high:2},unit:"drop"});
 for(const s of ["3–1 tablets","1/0 tablets","1–2 unknown"])expect(reading(s).q).toBeUndefined();
});

it.each([["2 to 3 tablets",2,3,"tab"],["2 ถึง 3 เม็ด",2,3,"tab"],["between one and two drops",1,2,"drop"],["0.5 through 2 hours",0.5,2,undefined]] as const)("checks original ordered endpoints before selection: %s",(s,low,high,unit)=>{
 const x=reading(s);if(unit)expect(x.q?.dose).toMatchObject({unit,range:{low,high}});else expect(x.q).toBeUndefined();
});
it("never accepts reversed bounds or exchanges plain conjunction for the authored range frame",()=>{
 for(const s of ["3 to 2 tablets","2 and 3 tablets","between 2 to 3 tablets","2 to 1.5 mg","3 ถึง 2 เม็ด"])expect(reading(s).q).toBeUndefined();
});
it.each([
 ["1 mg to 3 mg",1,3,"mg"],["between 1 tablet and 2 tablets",1,2,"tab"],
 ["two and three quarters to three tablets",2.75,3,"tab"],["half to three quarters of a tablet",0.5,0.75,"tab"],
 ["1 to 2 million units",1e6,2e6,"U"],["500000 to 1 million units",500000,1e6,"U"],
 ["1 million to 2 million units",1e6,2e6,"U"],["1 mg to 2 million mg",1,2e6,"mg"],
 ["1.5 mg through 2 mg",1.5,2,"mg"],["หนึ่ง",0,0,undefined]
] as const)("retains source-owned scalar/unit alternatives and comparison: %s",(s,low,high,unit)=>{
 const q=reading(s).q;if(unit){expect(q?.source.text).toBe(s);expect(q?.dose).toMatchObject({unit,range:{low,high}});}else expect(q).toBeUndefined();
});
it.each(["3 mg to 2 mg","2 mg to 3 mL","1 mg to 3","one third to a quarter of a tablet","two and five quarters of a tablet","1 tablet and 2 tablets"])("requires genuine shared bounds without normalizing an incompatible or missing unit: %s",s=>expect(reading(s).q).toBeUndefined());

it.each([["half of one tablet",0.5],["three quarters of one tablet",0.75],["two of one tablet",undefined],["half of two tablets",undefined]] as const)("requires a true proper fraction to read singular partitive numeral as a determiner: %s",(s,n)=>{
 expect(reading(s).q?.dose?.value).toBe(n);
});
it("retains full pre-migration native value, ordered bounds, canonical unit and actual standard/dotted extents in the original source grid",async()=>{
 const {originalQuantity,dottedQuantity}=await import("../../src/composition/grammar/action/quantity-source");
 let compared=0;const problems:string[]=[];
 const number=["one","0","two","0.5","0.005","1/2","half","one third","three quarters","two and a half","one and one quarter","two and three quarters","one million","half a million","three quarters of a million","0.5 to 2","one third to two thirds","1 to 2 million","1 million to 2 million","between one quarter and a half","1–2","between 1 and 3","between one and two million","2.5M"];
 for(const m of number)for(const article of [""," of a"," of whole entire"," of one"])for(const u of ["tablet","mg.","มก.","capsules","mg","mL","drops"]){
   const s=m+article+" "+u,tokens=tokenize(s),ctx={tokens,limit:tokens.length,state:new ParserState(s,tokens),dateSpans:[]};
   const n=reading(s);
   for(const old of [originalQuantity,dottedQuantity]){const v=old.at(tokens,0,ctx);if(!v||v.end!==tokens.length)continue;
     compared++;
     const a=v.row.dose!,b=n.q?.dose;if(!b||a.unit!==b.unit||a.value!==b.value||a.range?.low!==b.range?.low||a.range?.high!==b.range?.high)problems.push(s+":"+JSON.stringify([a,b]));
   }
 }
 expect(problems).toEqual([]);expect(compared).toBeGreaterThan(100);
});
