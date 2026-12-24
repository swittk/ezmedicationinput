import {it,expect} from "vitest";
import {families,install} from "../../src/composition/registry";
import {checkBoundedGrammar,requireLexicalWork} from "../../src/composition/bounded";
import {divisor,divisorGrammar} from "../../src/composition/grammar/quantity-division/cardinality";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
// The checked grammar is shared; each example still supplies a fresh original token tape.
const readOriginal=install(families,[divisor]);
function selected(text:string,locale:"th"|"en"="en") {
 const options={locale},tokens=tokenize(text,options),ctx={tokens,options,state:new ParserState(text,tokens),limit:tokens.length,dateSpans:[]};
 return readOriginal(ctx).best(divisor)?.value;
}
it.each([["divided into 17 equal doses",17],["in three divided doses",3],["in seventeen doses",17],["แบ่งเป็น 3 ครั้ง",3],
 ["divide in 2 to 3 doses",undefined],["in two or four equal doses",undefined],["divided into between 3 and 5 doses",undefined],
 ["divided into 4-6 doses",undefined],["in seventeen through twenty doses",undefined],["in two or seventeen doses",undefined]] as const)("discharges only matching original classifier around point/range/alternative: %s",(s,count)=>{
 const r=selected(s,s.startsWith("แบ่ง")?"th":"en");expect(r).toBeDefined();expect(r!.count).toBe(count);expect(r!.source.range).toEqual({start:0,end:s.length});expect(r!.source.text).toBe(s);
});
it.each(["in 0 doses","in 2.5 doses","in three times","แบ่งเป็น 3 doses","divided three doses","in 3 days","in six or two tablets","in 3 to 2 doses","in between 3 and 1 doses","in 2 to 3.5 doses","in 0-2 doses","in 2 and 3 doses"])("rejects a wrong count, missing required connector or foreign classifier: %s",s=>{
 expect(selected(s,s.startsWith("แบ่ง")?"th":"en")).toBeUndefined();
});
it("physically certifies all new lexical connectors and roles through the same original positive number source",()=>{
 const proof=requireLexicalWork(divisorGrammar);expect(proof.supported).toBe(true);
 const g={lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)};
 const c=checkBoundedGrammar(g);expect(c.supported).toBe(true);expect(c.rows.find(r=>r.id==="division.discharge-classifier")!.issues).toEqual([]);
});
