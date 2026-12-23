import {expect,it} from "vitest";
import {boundedPort,compileBoundedGrammar,lexicalFact,lexicalVocabulary,oneOf,tokenText,deriveUnary,fromLeft} from "../../src/composition/bounded";
interface Word{word:string}
const aliases=[{surface:["rinse"],meaning:"gargle"},{surface:["rinse","mouth"],meaning:"rinse-mouth"},
  {surface:["rinse","mouth"],meaning:"distinct-clinic-reading"},{surface:["mouth"],meaning:"anatomy"},
  {surface:["rinse","mouth","care"],meaning:"registered-three-word"}] as const;
const table=lexicalVocabulary(aliases,r=>r.surface,tokenText<Word>("word"));
const part=oneOf(true),p=boundedPort<{x:true},string>("audit.alias-reading",{x:part},{lexical:table}),root=boundedPort<{x:true},string>("audit.word-group",{x:part});
const publish=deriveUnary({id:"audit.select-alias",input:p,out:root,assign:{x:fromLeft("x")},selectedInputs:"left",realize:(_f,x)=>x.value});
const grammar=compileBoundedGrammar({lexicalPorts:[p],phraseRules:[publish]});
const raw="rinse mouth care rinse mouth care".split(" ").map(word=>({word})), at=(i:number)=>table.at(raw,i);
const issue=(m:ReturnType<typeof at>[number])=>({...lexicalFact(p,m.start,m.end,{x:true as const},m,m.row.meaning,0,m.row.meaning),vocabularyMatch:m});
it("keeps both equal-spelling analyses, the shorter proper prefix and the longest alias on every actual occurrence",()=>{
 expect(table).toMatchObject({maxWidth:3,perStart:4,perEnd:3});
 for(const i of [0,3]){
  const seen=at(i);expect(seen.map(m=>[m.start,m.end,m.row.meaning])).toEqual([
    [i,i+1,"gargle"],[i,i+2,"rinse-mouth"],[i,i+2,"distinct-clinic-reading"],[i,i+3,"registered-three-word"]]);
  const c=grammar.parse(raw.length,seen.map(issue),undefined,raw);
  expect(c.at(p,i,i+2)[0].supports.map(s=>s.value).sort()).toEqual(["distinct-clinic-reading","rinse-mouth"]);
  expect(c.at(root,i,i+3)[0].value).toBe("registered-three-word");
  for(const m of seen){expect(m.first).toBe(raw[i]);expect(m.last).toBe(raw[m.end-1]);}
 }
});
it("rejects an equal-spelling occurrence from a different position, a copied wrapper and another table",()=>{
 const m=at(0)[1],e=issue(m),lookalike={...m},wrong=at(3)[1];
 const other=lexicalVocabulary(aliases,r=>r.surface,tokenText<Word>("word")).at(raw,0)[1];
 for(const evidence of [wrong,lookalike,other])expect(()=>grammar.parse(raw.length,[{...e,vocabularyMatch:evidence}],[root],raw)).toThrow();
 expect(()=>grammar.parse(raw.length,[e,e],[root],raw)).toThrow();
 expect(()=>grammar.parse(raw.length,[e],[root],raw.slice())).toThrow();
});
it("rejects reusing sealed evidence after an interior original token's text changes",()=>{
 const a="rinse mouth care".split(" ").map(word=>({word})),m=table.at(a,0)[3],e=issue(m);
 a[1].word="foot";expect(()=>grammar.parse(a.length,[e],[root],a)).toThrow();
});