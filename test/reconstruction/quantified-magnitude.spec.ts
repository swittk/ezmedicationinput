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
