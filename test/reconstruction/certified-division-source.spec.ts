import {expect,it} from "vitest";
import {checkBoundedGrammar,hasLexicalMapping,type VocabularyMatch} from "../../src/composition/bounded";
import type {Constituent} from "../../src/composition/kernel";
import {families,install} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import type {Source} from "../../src/composition/grammar/action/terms";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
it("binds both equal-spelling authored totals and unequal divisors to their actual immutable original row and issuer",()=>{
  const text="Take 600 mg/day in 3 divided doses. Take 600 mg/day in 2 divided doses.";
  const tokens=tokenize(text,{}),ctx={tokens,state:new ParserState(text,tokens),limit:tokens.length,dateSpans:[]};
  const root=install(families,[completedUtterance])(ctx).best(completedUtterance)!;
  const receipts:{id:string;first:object;value?:number}[]=[];
  function inspect(f:Constituent<any>){const p=f.proof;
    if(p.kind==="lexical"){
      if(!["quantity.original-cardinality","quantity.original-period-total"].includes(f.port.id))return;
      expect(hasLexicalMapping(f.port)).toBe(true);
      const m=p.vocabularyMatch as VocabularyMatch<unknown,{source:Source;count?:number}>;
      expect(m.start).toBe(f.start);expect(m.end).toBe(f.end);expect(m.first).toBe(tokens[f.start]);expect(m.last).toBe(tokens[f.end-1]);
      expect(p.source).toBe(m.row.source);expect(f.value).toBe(m.row);expect(p.producer).toBeDefined();
      receipts.push({id:f.port.id,first:m.first as object,value:m.row.count});
    }else if(p.kind==="unary")inspect(p.input);else {inspect(p.left);inspect(p.right);}
  }
  inspect(root);
  expect(receipts.filter(r=>r.id==="quantity.original-cardinality").map(r=>r.value)).toEqual([3,2]);
  expect(new Set(receipts.map(r=>r.first)).size).toBe(4);
  expect(root.value.members.map(m=>m.administration?.quantity.value)).toEqual([200,300]);
  const cert=checkBoundedGrammar({lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)});
  for(const id of ["quantity.period-before-divisor","quantity.period-after-divisor","quantity.period-divides-amount","quantity.compact-total-divisor"]){
    const row=cert.rows.find(r=>r.id===id)!;
    expect(row.issues).toEqual([]);expect(row.leftBucket==="unbounded"&&row.rightBucket==="unbounded").toBe(false);
  }
});