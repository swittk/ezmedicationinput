import {expect,it} from "vitest";
import {boundedPort,compileBoundedGrammar,deriveUnary,fromLeft,lexicalVocabulary,declaredLexical,lexRead,oneOf,slot,tokenText} from "../../src/composition/bounded";
import {is} from "../../src/composition/kernel";
import {originalMatch} from "../../src/composition/original-source";
import {originalReceipts} from "../../src/composition/registered-source";
import {install,type GrammarFamily} from "../../src/composition/registry";
import {ParserState,type Token} from "../../src/parser-state";
import type {CompositionSourceContext as C} from "../../src/composition/source-context";
import {tokenize} from "../../src/parser";
const words=["local","care"],rows=[{words,role:"admin" as const},{words,role:"advice" as const}];
const aliases=lexicalVocabulary<typeof rows[number],Token>(rows,row=>row.words,tokenText<Token>("lower"));
const role=oneOf("admin","advice"),p=boundedPort<{role:"admin"|"advice"},typeof rows[number]>("receipt.origin",{role},declaredLexical(aliases,{role:lexRead("row","role")},lexRead("row"),{source:"match",preference:lexRead("row","role")}));
const q=boundedPort<{role:"admin"|"advice"},typeof rows[number]>("receipt.positive",{role});
const allow=deriveUnary({id:"receipt.only-advice-role",input:p,out:q,requires:[is(slot(p,"role"),"advice")],assign:{role:fromLeft("role")},selectedInputs:"left",realize:(_f,a)=>a.value});
const text="local care",tokens=tokenize(text,{}),ctx:C={tokens,state:new ParserState(text,tokens),limit:tokens.length,dateSpans:[]};
const family:GrammarFamily={lexicalPorts:[p],phraseRules:[allow]};
it("keeps both homographic original rows; the eligible role selects its own mapped meaning",()=>{
 const c=install([family],[q])(ctx),v=c.best(q)!;
 expect(v.value).toBe(rows[1]);expect(c.at(p,0,2)).toHaveLength(2);
 if(v.proof.kind!=="unary"||v.proof.input.proof.kind!=="lexical")throw Error("missing original evidence");
 expect(v.proof.input.proof.vocabularyMatch).toBe(aliases.at(tokens,0)[1]);
 expect(v.proof.input.proof.producer).toBe(p);
});
it("rejects a switched row, differently selected payload, live role, preference, or repeated occurrence",()=>{
 const [a,b]=originalReceipts([p],ctx),g=compileBoundedGrammar(family);
 const check=(facts:typeof a[])=>g.parse(2,facts.map(f=>({...f,producer:p})),[q],ctx.tokens,undefined,new Map([[p,ctx]]));
 expect(check([a,b]).best(q)?.value).toBe(rows[1]);
 for(const bad of [[{...a,vocabularyMatch:b.vocabularyMatch}],[{...a,selectedResult:b.selectedResult}],[{...a,value:b.value}],[{...a,preference:b.preference}],[{...a,source:b.source}],[a,a]])expect(()=>check(bad)).toThrow();
});
it("can use the authentic match as source without materializing text; lookalikes and a borrowed vector cannot replace it",()=>{
 const root=install([family],[q])(ctx).best(q)!;
 const child=root.proof.kind==="unary"?root.proof.input.proof:undefined;
 if(child?.kind!=="lexical")throw Error("lost original evidence");
 expect(child.vocabularyMatch).toBe(aliases.at(tokens,0)[1]);expect(child.source).toBe(child.vocabularyMatch);
 const m=aliases.at(tokens,0)[1];
 for(const other of [{...m},aliases.at(tokens.slice(),0)[1]])expect(()=>originalMatch(ctx,p,other)).toThrow();
 expect(()=>originalMatch(ctx,p,m,tokens[1])).toThrow();
});
