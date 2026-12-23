import {it,expect} from "vitest";
import {AdviceArgumentRole, type ParseOptions} from "../../src/types";
import {tokenize,clauseProjectionDependencies} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import {lexInput} from "../../src/lexer/lex";
import type {HpsgClauseContext} from "../../src/hpsg/rule-context";
import {actionLexicalReceipts} from "../../src/composition/grammar/action/lexicon";
import {headPort,nominalPort,type Source,type LocalNominal,type LexicalHead} from "../../src/composition/grammar/action/terms";

function lexical(text:string,options:ParseOptions={}){
  const tokens=tokenize(text,options),state=new ParserState(text,tokens);
  const ctx:HpsgClauseContext={tokens,state,rawTokens:lexInput(text,options),limit:tokens.length,
    dateSpans:[],clinicalCache:{},options,deps:clauseProjectionDependencies(state,options)};
  const receipts=actionLexicalReceipts(ctx);
  for(const r of receipts){
    const source=r.source as Source;
    expect(source.first).toBe(tokens[r.start]);expect(source.last).toBe(tokens[r.end-1]);
    expect(source.range).toEqual({start:tokens[r.start].sourceStart,end:tokens[r.end-1].sourceEnd});
    expect(text.slice(source.range.start,source.range.end)).toBe(source.text);
    if(r.port===headPort || r.port===nominalPort)expect((r.value as LexicalHead|LocalNominal).source).toBe(source);
    if(r.port===headPort) {
      const head=r.value as LexicalHead;
      expect(head.frame.span).toBe(source.range);
      expect(head.frame.args).toEqual([]); // Intrinsic head valence is not a composed or relocated argument.
    }
  }
  return {tokens,receipts};
}
it("emits both overlapping custom Material extents as original choices at each position",()=>{
  const short={role:AdviceArgumentRole.Material,code:"short-water",display:"Warm water"};
  const long={...short,code:"long-water",display:"Clinic preparation"};
  const phrase="Mix with warm water then wash hands";
  const {receipts}=lexical(phrase+". "+phrase,{instructionConceptMap:{"warm water":short,"warm water then wash hands":long}});
  for(const [code,expected] of [[short.code,"warm water"],[long.code,"warm water then wash hands"]] as const){
    const nominals=receipts.filter(r=>r.port===nominalPort).map(r=>r.value as LocalNominal)
      .filter(r=>r.argument.conceptId===code);
    const positions=new Set(nominals.map(n=>n.source.first));
    expect(positions.size).toBe(2);
    for(const n of nominals){expect(n.source.text).toBe(expected);expect(n.argument.span).toBe(n.source.range);}
  }
  for(const lemma of ["mix","wash"]){
    const refs=receipts.filter(r=>r.port===headPort).map(r=>r.value as LexicalHead).filter(r=>r.frame.predicate.lemma===lemma);
    expect(new Set(refs.map(h=>h.source.first)).size,JSON.stringify(refs.map(h=>[h.source.text,h.source.range]))).toBe(2);
    expect(new Set(refs.map(h=>h.frame)).size).toBeGreaterThanOrEqual(2);
  }
});
it("retains original amount, site and route receipts without assigning another head",()=>{
  const {receipts}=lexical("Take 1 tablet orally. Wash hands. Take 1 tablet orally. Wash hands.");
  for(const test of [(n:LocalNominal)=>n.dose?.value===1 && n.dose.unit==="tab",(n:LocalNominal)=>n.argument.role===AdviceArgumentRole.Site && n.source.text==="hands"]){
    const values=receipts.filter(r=>r.port===nominalPort).map(r=>r.value as LocalNominal).filter(test);
    expect(new Set(values.map(v=>v.source.first)).size).toBe(2);
  }
  expect(new Set(receipts.filter(r=>r.port.id==="action.route"&&(r.source as Source).text==="orally").map(r=>(r.source as Source).first)).size).toBe(2);
});
it("retains both genuine abbreviation extents without consuming unrelated punctuation",()=>{
  for(const [s,expected,unit] of [
    ["รับประทาน 600 มก. ต่อวัน แบ่งเป็น 3 ครั้ง",["600 มก","600 มก."],"mg"],
    ["Take 2 mg. per day",["2 mg","2 mg."],"mg"],
    ["Take 2 tablets. Wash hands.",["2 tablets"],"tab"]
  ] as const){
    const {receipts}=lexical(s),q=receipts.filter(r=>r.port===nominalPort).map(r=>r.value as LocalNominal)
      .filter(n=>n.dose?.unit===unit);
    expect(q.map(n=>n.source.text)).toEqual(expected);
    for(const n of q){expect(n.argument.normalized).toBe(unit);expect(n.argument.quantity?.unit).toBe(unit);}
  }
});
