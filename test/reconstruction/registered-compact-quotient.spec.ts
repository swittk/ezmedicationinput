import {it,expect} from "vitest";
import {checkLexicalWork} from "../../src/composition/bounded";
import {install,families} from "../../src/composition/registry";
import {compact,periodTotalGrammar} from "../../src/composition/grammar/quantity-division/period-total";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import type {ParseOptions} from "../../src/types";
// The checked grammar is shared; each example still supplies a fresh original token tape.
const readOriginal=install(families,[compact]);
function lookup(s:string,options:ParseOptions={}){
 const tokens=tokenize(s,options),ctx={tokens,options,state:new ParserState(s,tokens),limit:tokens.length,dateSpans:[]};
 return {tokens,value:readOriginal(ctx).best(compact)?.value};
}
it.each([["300-600 mg/day","mg",1,"d"],["0–2 mg/day","mg",1,"d"],["between 0 and 2 mg/day","mg",1,"d"],["one and a half mg/day","mg",1,"d"],["10 mg/kg/24h","mg/kg",24,"h"],["1 million U/day","U",1,"d"]] as const)("preserves original numerator and its true denominator, %s",(s,u,period,periodUnit)=>{
 const {tokens,value}=lookup(s);
 expect(value).toBeDefined();const x=value!.dose.periodTotal!;
 expect(x.denominators[x.denominators.length-1]).toMatchObject({value:period,unit:periodUnit});expect(value!.dose.unit).toBe(u);
 expect(value!.source.first).toBe(tokens[0]);expect(value!.source.last).toBe(tokens[tokens.length-1]);expect(value!.source.text).toBe(s);
 const word=tokens[tokens.length-1];expect(word.originalUnitQuotient).toMatchObject({unit:u,period,periodUnit});
 expect(value!.dose.value).toBeUndefined();
});
it.each(["0 mg/day","0-0 mg/day","500 mg/4h","10 mg/kg/min","5 blzzz/day","2 mg/day/day","600 mg/0d"])("does not invent a daily administered dose or start a runtime from %s",s=>{expect(lookup(s).value).toBeUndefined();});
it("admits the original configured numerator once and certifies only the token and all real family sources",()=>{
 const option:ParseOptions={unitMap:{qzx:"mg"}};const known=lookup("20 qzx/day",option);
 expect(known.value?.dose.unit).toBe("mg");expect(lookup("20 qzx/day").value).toBeUndefined();
 const p=checkLexicalWork(periodTotalGrammar);expect(p.supported).toBe(true);expect(p.ports).toHaveLength(1);expect(p.ports[0].work?.basis).toBe("token-record");
});
