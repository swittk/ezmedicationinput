import {tokenize} from "../src/parser";
import {ParserState} from "../src/parser-state";
import {originalReceipts} from "../src/composition/registered-source";
import {families} from "../src/composition/registry";
import {expect,it} from "vitest";
import {boundedPort,compileBoundedGrammar,oneOf,original,lexRead,lexConst,lexCase,declaredLexical,readMatched,requireLexicalWork,mappedLexical} from "../src/composition/bounded";
import {functionalSource,lexicalVocabulary,storedToken,locatedTokenRecord,sourceWork} from "../src/composition/vocabulary";
it("rejects a real previously density-certified suffix scanner and an unrestricted eager mapper independently",()=>{
 let visits=0;const bad=functionalSource<string,number>((tokens,i)=>{let n=0;for(let j=i;j<tokens.length;j++){visits++;n++;}return {row:n,end:i+1};});
 const p=boundedPort<{},number>("one-per-start-scan",{},declaredLexical(bad,{},lexRead("row")));
 const trie=lexicalVocabulary(["x"],w=>[w]);const q=boundedPort<{},number>("unbounded-row-map",{},mappedLexical(trie,(_m,c:{tokens:readonly string[]})=>({facet:{},value:c.tokens.reduce(n=>n+1,0)})));
 const spec={lexicalPorts:[p,q],phraseRules:[]};const g=compileBoundedGrammar(spec);
 expect(g.certificate.supported).toBe(true);expect(g.lexicalWork.supported).toBe(false);
 expect(g.lexicalWork.ports[0].issues).toHaveLength(1);expect(g.lexicalWork.ports[1].issues).toHaveLength(1);
 expect(()=>compileBoundedGrammar(spec,{requireLexicalWork:true})).toThrow(/Uncertified original lexical work/);
 for(const n of [16,32,64,128]){visits=0;const tok=Array(n).fill("x");for(let i=0;i<n;i++)bad.at(tok,i);expect(visits).toBe(n*(n+1)/2);}
});
it("admits a certified real table row with no eager hidden computation and no context passed to winner realization",()=>{
 type T={lower:string;id:number};const ts=[{lower:"a",id:1}];const rows=[{word:"a",kind:"primary",label:"A"},{word:"a",kind:"alternate",label:"B"}];
 const vocab=lexicalVocabulary<typeof rows[number],T>(rows,r=>[r.word],["lower"]);let selected=0;
 const realizer=({match}:any)=>{selected++;return match.row.label;};
 const p=boundedPort<{role:string;owner:object},string>("choice",{role:oneOf("primary","alternate"),owner:original()},
   declaredLexical(vocab,{role:lexRead("row","kind"),owner:lexRead("source")},{realize:realizer},{
    preference:lexCase(lexRead("row","kind"),[["primary",lexConst("0")]],lexConst("1"))}));
 const g=compileBoundedGrammar({lexicalPorts:[p],phraseRules:[]},{requireLexicalWork:true}),ctx={tokens:ts};
 const matches=vocab.at(ts,0);const fs=matches.map(m=>readMatched(p,m,ctx,m));
 expect(selected).toBe(0);const c=g.parse(1,fs,[p],ts,ctx);expect(selected).toBe(0);
 expect(c.best(p)?.value).toBe("A");expect(selected).toBe(1);expect(fs[0].selectedResult!.value).toBe("A");expect(c.best(p)?.value).toBe("A");expect(selected).toBe(1);expect(c.at(p,0,1)).toHaveLength(2);
});
it("certifies data-only token and original endpoint lookup with one shared source pass, no remaining-suffix iteration",()=>{
 type T={left:number;right:number;entry?:{start:number;end:number}};
 const tries=locatedTokenRecord<T,{start:number;end:number}>("end",["entry"],["start"],["end"],{first:"left",last:"right"});
 const t=storedToken<T,number>("left"),a=boundedPort<{},object>("pair",{},declaredLexical(tries,{},lexRead("row"))),
 b=boundedPort<{},number>("original-token",{},declaredLexical(t,{},lexRead("row")));
 const specs={lexicalPorts:[a,b],phraseRules:[]};expect(requireLexicalWork(specs).supported).toBe(true);expect(sourceWork(tries)?.basis).toBe("indexed-original-endpoints");
 const ts:T[]=Array.from({length:128},(_,i)=>({left:i,right:i+1,entry:{start:0,end:i+1}})),ctx={tokens:ts},g=compileBoundedGrammar(specs,{requireLexicalWork:true});
 const fs=ts.map((_,i)=>{const m=tries.at(ts,i+1)!;expect(m.start).toBe(0);return readMatched(a,m,ctx,m);});
 expect(g.parse(128,fs,[a],ts,ctx).best(a)?.value).toBe(ts[127].entry);
});

it("requires matching and active projection to be work-certified in every real installed family",async()=>{
 const {punctuationSources}=await import("../src/composition/grammar/program/terminal");
 const stock=requireLexicalWork({lexicalPorts:punctuationSources});
 expect(stock.supported).toBe(true);
 const kinds=Object.fromEntries(stock.ports.map(p=>[p.id,p.work?.basis]));
 expect(kinds).toMatchObject({"program.stop":"immutable-trie","program.comma":"immutable-trie","program.sentence-end":"immutable-trie"});
 const input=", ; . ! ?",tokens=tokenize(input),facts=originalReceipts(punctuationSources,{tokens,state:new ParserState(input,tokens),limit:tokens.length});
 const occurrences=(id:string)=>facts.filter(f=>f.port.id===id).map(f=>tokens[f.start].original);
 expect(occurrences("program.sentence-end")).toEqual([".","!","?"]);expect(occurrences("program.stop")).toEqual([";",".","!","?"]);expect(occurrences("program.comma")).toEqual([","]);
 for(const family of families)expect(requireLexicalWork(family).supported).toBe(true);
});

it("qualifies a registered spelling only on actual original bytes and adjacent gap, not reconstituted token text",async()=>{
 const {literalSpelling}=await import("../src/composition/lexical-spelling");
 const v=lexicalVocabulary([{word:"if",needs:true}],r=>[r.word],["lower"]);
 const p=boundedPort<{},unknown>("genuine.source",{},declaredLexical(v,{},lexRead("row"),{
   source:"occurrence",spelling:literalSpelling({text:["word"],mode:"literal",caseFold:true,requireFollowingGap:{field:["needs"]}})}));
 const proof=requireLexicalWork({lexicalPorts:[p]}).ports[0];expect(proof.physicalSpelling?.followingMultiplicity).toBe(1);
 const tokens=[{lower:"if",sourceStart:0,sourceEnd:2},{lower:"dizzy",sourceStart:3,sourceEnd:8}];
 const m=v.at(tokens,0)[0];expect(readMatched(p,m,{tokens,state:{input:"IF dizzy"}} as any,m).start).toBe(0);
 expect(()=>readMatched(p,m,{tokens,state:{input:"IF[dizzy"}} as any,m)).toThrow(/Ineligible/);
});

it("keeps authentic coextensive tokenizer expansion incidences on the nominating endpoint",()=>{
 type T={start:number;end:number;opening?:{a:number;b:number};closing?:{a:number;b:number}};
 const physical={first:"start",last:"end"};
 const opening=locatedTokenRecord<T,{}>("start",["opening"],["a"],["b"],physical),closing=locatedTokenRecord<T,{}>("end",["closing"],["a"],["b"],physical);
 const ts:T[]=[{start:0,end:1},{start:0,end:1,opening:{a:0,b:4}},{start:2,end:4},{start:2,end:4,closing:{a:0,b:4}}];
 expect([opening.at(ts,1)?.start,opening.at(ts,1)?.end]).toEqual([1,3]);
 expect([closing.at(ts,4)?.start,closing.at(ts,4)?.end]).toEqual([0,4]);
});
it("all original positive coordination headings and both paired-token orientations are source-work certified",async()=>{
 const {certifiedCoordinationGrammar}=await import("../src/composition/grammar/coordination/certified");
 for(const locale of ["en","th"]){const g=certifiedCoordinationGrammar.configured!.using({locale} as any);
  const report=requireLexicalWork(g);
  expect(report.supported).toBe(true);
  expect(Object.fromEntries(report.ports.map(p=>[p.id,p.work?.basis]))).toMatchObject({
   "coordinate.original-choice-heading":"immutable-trie","coordinate.original-opening":"indexed-original-endpoints",
   "coordinate.original-enclosure":"indexed-original-endpoints","anatomy.original-unilateral-complement":"immutable-trie",
   "allowance.original-scope-heading":"immutable-trie"
  });
 }
});
