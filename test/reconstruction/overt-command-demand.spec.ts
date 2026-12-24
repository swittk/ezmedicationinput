import {it,expect} from "vitest";
import {boundedPort,deriveUnary,deriveBinary,checkBoundedGrammar,compileBoundedGrammar,lexicalVocabulary,declaredLexical,lexRead,mappedLexical,functionalSource,tokenText} from "../../src/composition/bounded";
import {sourceRegion,compileRegions} from "../../src/composition/region";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {originalReceipts} from "../../src/composition/registered-source";
import {ParserState,type Token}from "../../src/parser-state";
import {tokenize}from "../../src/parser";
const punctuation=boundedPort<{},string>("example.hard",{},{lexical:"unit"}),source=boundedPort<{},string>("example.atom",{},{lexical:"unit"}),
 cue=boundedPort<{},string>("example.derived",{}),out=boundedPort<{},string>("example.out",{}),
 reg=sourceRegion(punctuation).withEnds(cue),base={assign:{},selectedInputs:"none" as const,realize:()=>"x"};
it("offers the physically closed end as well as the next overt local nomination, never every pair of cues",()=>{
 const n=256,hits=new Uint8Array(n+1);for(let j=3;j<n;j+=3)hits[j]=1;
 const endAt=compileRegions(new Set([reg.suffix.region]),new Map([[punctuation,new Int32Array(n+1)]]),new Map(),n,new Map(),new Set([reg.suffix.region]),new Map([[cue,hits]]));
 for(let i=0;i<n;i++){const actual:number[]=[];for(let j=i+1;j<=n;j++)if(endAt(reg.suffix,i,j))actual.push(j);
  expect(actual).toEqual([...new Set([Math.min(n,3*(Math.floor(i/3)+1)),n])]);}
});
it("offers the true nearest site of EACH declared source class and the exterior end in either declaration order",()=>{
 const extra=boundedPort<{},string>("example.second-source",{}),n=16,A=new Uint8Array(n+1),B=new Uint8Array(n+1);
 A[3]=A[7]=A[10]=1;B[4]=B[6]=B[10]=1;
 for(const rights of [[cue,extra],[extra,cue]]){
  const q=sourceRegion(punctuation).withEnds(...rights).suffix,lookup=compileRegions(new Set([q.region]),
    new Map([[punctuation,new Int32Array(n+1)]]),new Map(),n,new Map(),new Set([q.region]),new Map([[cue,A],[extra,B]]));
  for(let start=0;start<n;start++){
    const offered=Array.from({length:n-start},(_,j)=>start+j+1).filter(end=>lookup(q,start,end));
    expect(offered).toEqual([...new Set([Array.from(A).findIndex((x,i)=>i>start&&x===1),Array.from(B).findIndex((x,i)=>i>start&&x===1),n].filter(x=>x!==-1))].sort((a,b)=>a-b));
  }
 }
});
it("refuses circular, entirely unregistered, or region-dependent boundary nominations",()=>{
 const ending=deriveUnary({id:"example.finish",input:source,out,fromRegion:reg.suffix,...base});
 const valid=deriveBinary({id:"example.boundary",left:source,right:source,out:cue,...base});
 const test=(phraseRules:Parameters<typeof checkBoundedGrammar>[0]["phraseRules"])=>checkBoundedGrammar({lexicalPorts:[punctuation,source],phraseRules});
 const legal=test([valid,ending]);expect(legal.supported,JSON.stringify(legal)).toBe(true);expect(test([ending]).supported).toBe(false);
 expect(test([deriveUnary({id:"example.circular",input:out,out:cue,...base}),ending]).supported).toBe(false);
 expect(test([deriveUnary({id:"example.nonlocal",input:source,out:cue,atEnd:true,...base}),ending]).supported).toBe(false);
});
it("each independently owned measured choice arm keeps both visits as the source grows",()=>{
 let previous=0,previousGrowth=0;for(const n of [2,4,8,16,32,64]){
  const source=Array.from({length:n},(_,i)=>"take "+(i+1)+" tablets at 08:00 and at 20:00 on "+(i%2?"Monday":"Tuesday")).join(" or ")+".",tokens=tokenize(source,{});
  const r=recognize({state:new ParserState(source,tokens),tokens,limit:tokens.length,dateSpans:[]}),ms=r.best(completedUtterance)!.value.members;
  expect(ms).toHaveLength(n);
  for(let i=0;i<n;i++){const m=ms[i];expect(m.administration?.quantity.value).toBe(i+1);
   expect(m.synsem.head.schedule?.timeOfDay).toEqual(["08:00:00","20:00:00"]);expect(m.synsem.head.schedule?.dayOfWeek).toEqual([i%2?"mon":"tue"]);expect(m.choice).toBeDefined();}
  const growth=r.metrics.binaryAttempts-previous;if(n>=8)expect(growth).toBeLessThanOrEqual(2*previousGrowth);previousGrowth=growth;previous=r.metrics.binaryAttempts;
 }
});

it("uses original lexical and derived readings of one exterior class without inventing a cue or re-running the lexical provider",()=>{
 const table=(name:string)=>lexicalVocabulary<string,Token>([name],w=>[w],tokenText<Token>("lower"));
 const word=(name:string)=>boundedPort<{},string>("lex-end."+name,{},declaredLexical(table(name),{},lexRead("row")));
 const x=word("x"),stop=word("."),mark=word("mark"),mixed=word("if"),held=boundedPort<{},string>("lex-end.held",{});
 const local=sourceRegion(stop).withEnds(mixed).suffix;
 const end=deriveUnary({id:"lex-end.require-bound",input:x,out:held,fromRegion:local,...base});
 const double=deriveBinary({id:"lex-end.marked-pair",left:mark,right:mark,out:mixed,...base});
 const grammar={lexicalPorts:[x,stop,mark,mixed],phraseRules:[end,double]},run=compileBoundedGrammar(grammar,{requireLexicalWork:true});
 for(const [text,expected] of [["x if x if x",[0,2,4]],["x mark mark x if x mark mark x",[0,3,5,8]],["x mark x",[2]]] as const){
  const tokens=tokenize(text,{}),ctx={tokens,state:new ParserState(text,tokens),limit:tokens.length,dateSpans:[]};
  const roots=originalReceipts(grammar.lexicalPorts,ctx),chart=run.parse(tokens.length,roots,undefined,tokens,undefined,new Map(grammar.lexicalPorts.map(p=>[p,ctx] as const)));
  expect(tokens.map((_,i)=>chart.at(held,i,i+1).length?i:-1).filter(i=>i>=0)).toEqual(expected);
 }
 const raw=boundedPort<{},string>("lex-end.fake",{},{lexical:"unit"});
 const callback=boundedPort<{},string>("lex-end.arbitrary",{},mappedLexical(table("if"),m=>({facet:{},value:m.row})));
 const noEnd=boundedPort<{},string>("lex-end.open",{},declaredLexical(functionalSource<string,string>((t,i)=>({row:t[i],end:i+1})),{},lexRead("row")));
 for(const invalid of [raw,callback,noEnd]){
  const r=deriveUnary({id:"lex-end.opposed",input:x,out:held,fromRegion:sourceRegion(stop).withEnds(invalid).suffix,...base});
  expect(checkBoundedGrammar({lexicalPorts:[x,stop,invalid],phraseRules:[r]}).supported).toBe(false);
 }
 const circular=deriveUnary({id:"lex-end.cycle",input:mixed,out:mixed,...base});expect(checkBoundedGrammar({...grammar,phraseRules:[end,double,circular]}).supported).toBe(false);
});

it("only a wholly original installed scope may shield the interior of an original boundary deduction",()=>{
 const protect=boundedPort<{},string>("example.original-protect",{},{lexical:"unit"});
 const cut=deriveBinary({id:"example.protected-cut",left:source,right:source,out:cue,scopes:[protect],...base});
 const finish=deriveUnary({id:"example.protected-finish",input:source,out,fromRegion:reg.suffix,...base});
 const deriveScope=deriveUnary({id:"example.fake-protect",input:source,out:protect,...base});
 const check=(lex:boolean,derived:boolean)=>checkBoundedGrammar({lexicalPorts:lex?[source,punctuation,protect]:[source,punctuation],
   phraseRules:derived?[finish,cut,deriveScope]:[finish,cut]});
 expect(check(true,false).supported).toBe(true);
 expect(check(false,false).supported).toBe(false);
 expect(check(false,true).supported).toBe(false);
 expect(check(true,true).supported).toBe(false);
});
