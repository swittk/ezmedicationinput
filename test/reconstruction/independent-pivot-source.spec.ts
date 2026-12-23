import {expect,it} from "vitest";
import {boundedPort,checkBoundedGrammar,compileBoundedGrammar,declaredLexical,deriveUnary,disjointUnion,functionalSource,lexRead,lexicalVocabulary,literal,oneOf,tokenText} from "../../src/composition/bounded";
import {originalReceipts} from "../../src/composition/registered-source";
import {tokenize} from "../../src/parser";
import {ParserState,type Token} from "../../src/parser-state";
import type {CompositionSourceContext as C} from "../../src/composition/source-context";
type Mask={a:boolean;b:boolean;c:boolean};const bits={a:oneOf(false,true),b:oneOf(false,true),c:oneOf(false,true)};
function fixture(other:"same"|"different"){
 const tw=tokenText<Token>("lower"),unit=lexicalVocabulary<string,Token>(["iv"],s=>[s],tw);
 const left=functionalSource<Token,string,C>((ts,i)=>ts[i].lower==="alpha"?{row:"A",end:ts.length-1}:undefined);
 const right=functionalSource<Token,string,C>((ts,i)=>ts[i].lower==="beta"?{row:"B",end:i+1}:undefined);
 const a=boundedPort<{},string>("pivot.first",{},declaredLexical(left,{},lexRead("row"))),b=boundedPort<{},string>("pivot.second",{},declaredLexical(right,{},lexRead("row"))),c=boundedPort<{},string>("pivot.fixed",{},declaredLexical(unit,{},lexRead("row")));
 const port=boundedPort<Mask,string>("pivot.union",bits), mask=(x:boolean,y:boolean,z:boolean)=>({a:literal(x),b:literal(y),c:literal(z)});
 const seed=(id:string,src:typeof a,assign:ReturnType<typeof mask>)=>deriveUnary({id,input:src,out:port,assign,selectedInputs:"left",realize:(_f,x)=>x.value});
 const lex=[a,b,c],grammar={lexicalPorts:lex,phraseRules:[seed("pivot.x",a,mask(true,false,true)),seed("pivot.y",b,mask(false,true,other==="same")),seed("pivot.z",c,mask(false,true,false)),disjointUnion({id:"pivot.concat",port,selectedInputs:"both",realize:(_f,l,r)=>l.value+"/"+r.value})]};
 return {lex,grammar,port};
}
function source(s:string){const tokens=tokenize(s,{}),ctx={tokens,state:new ParserState(s,tokens),limit:tokens.length,dateSpans:[]};return {tokens,ctx};}
it("licenses a single variable-width atom only when every potentially unbounded original alternative overlaps in a real occupied slot",()=>{
 for(const mode of ["same","different"] as const){
  const {grammar,port,lex}=fixture(mode),proof=checkBoundedGrammar(grammar);
  const e=proof.disjointExtentEvidence.filter(x=>x.port===port.id);
  if(mode==="different"){expect(e).toHaveLength(0);expect(proof.supported).toBe(false);expect(()=>compileBoundedGrammar(grammar)).toThrow(/pivot/);continue;}
  expect(e.length).toBeGreaterThan(0);for(const v of e)expect(v.variableAtoms.map(z=>z.source).sort()).toEqual(["pivot.x","pivot.y"]);
  const {tokens,ctx}=source("alpha pad iv beta"),facts=originalReceipts(lex,ctx);
  const c=compileBoundedGrammar(grammar).parse(tokens.length,facts,undefined,tokens,ctx);
  expect(c.best(port)?.value).toBeUndefined(); // two conflicting actual original atoms cannot coexist.
 }
});
it("counts actual source occurrences for the same tape; authentic pivot alternatives and the postfixed fixed role survive",()=>{
 const {grammar,port,lex}=fixture("same"),g=compileBoundedGrammar(grammar),{tokens,ctx}=source("alpha foo beta iv"),facts=originalReceipts(lex,ctx);
 const report=g.sourceCertificate(tokens.length,facts,tokens,ctx),chart=g.parse(tokens.length,facts,undefined,tokens,ctx);
 expect(chart.best(port)?.value).toBe("A/iv");expect(chart.at(port,2,3)[0]?.value).toBe("B");
 const evidence=report.disjointExtentEvidence.filter(x=>x.port===port.id);
 expect(evidence.length).toBeGreaterThan(0);
 for(const v of evidence){
  const by=Array.from({length:tokens.length+1},()=>0);
  for(let i=0;i<tokens.length;i++)for(let j=i+1;j<=tokens.length;j++)by[v.direction==="start"?i:j]+=chart.at(port,i,j).length;
  const bound=Number(v.fixedOnlyPerEndpoint)+v.variableAtoms.reduce((n,p)=>n+Number(p.atEndpoint)*Number(p.statesPerOriginal),0);
  expect(Math.max(...by)).toBeLessThanOrEqual(bound);
 }
 // A certificate of a smaller tape is only evidence about that tape;
 // it must never be combined with a parse over the original + other rows.
 const omitted=facts.filter(row=>row.port!==lex[0]);expect(g.parse(tokens.length,omitted,undefined,tokens,ctx).best(port)).toBeUndefined();
 expect(g.parse(tokens.length,facts,undefined,tokens,ctx).best(port)?.value).toBe("A/iv");
 const other=source("alpha foo beta iv");
 expect(()=>g.sourceCertificate(tokens.length,facts,other.tokens,other.ctx)).toThrow();
 expect(()=>g.sourceCertificate(tokens.length,[{...facts[0],producer:lex[1]}],tokens,ctx)).toThrow();
 expect(()=>g.sourceCertificate(tokens.length,[...facts,facts[0]],tokens,ctx)).toThrow();
 expect(()=>g.sourceCertificate(tokens.length,[{...facts[0],start:1}],tokens,ctx)).toThrow();
});
import {DisjointPosting} from "../../src/composition/kernel/disjoint-support";
import {install,families} from "../../src/composition/registry";
import {standingTime} from "../../src/composition/grammar/temporal/intersection";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
it("does not cross-multiply incompatible original rows at one crowded split or discard the one compatible peer",()=>{
 const index=new DisjointPosting<number>(["start","branch","end"]),metrics={supportSetComparisons:0},left={start:true,branch:false,end:true},right={start:false,branch:true,end:true},eligible={start:false,branch:true,end:false};
 for(let i=0;i<128;i++)index.add(left,i);
 // Many original left occurrences share one physical split; many different
 // real right occurrences share its other endpoint. Only the shared support
 // is inspected once, never 128×64 incompatible candidate lookups.
 for(let i=0;i<64;i++)expect([...index.candidates(right,metrics)]).toEqual([]);
 expect(metrics.supportSetComparisons).toBe(1);
 index.add(eligible,128);expect([...index.candidates({start:true,branch:false,end:false},metrics)]).toEqual([128]);
 index.add(eligible,129);expect([...index.candidates({start:true,branch:false,end:false},metrics)]).toEqual([128,129]);
});
it("bounds every real fixed-split standing-time row on the same complete installed tape as its cold parse, with six different original geometries",()=>{
 const parser=install(families),cases=[
  "Take 2 tablets.",
  "Take 1 tablet at 08:00 once daily on Monday for 5 days.",
  "Take 1 tablet at 08:00 or at 20:00.",
  "Do not take 3 tablets at 08:00. Take 1 tablet at noon.",
  "Take 2 tablets daily, maximum 3 tablets per day.",
  "Take 2 tablets daily, maximum 3 "+"of ".repeat(51)+"tablets per day.",
  "กิน 1 เม็ด ตอนเที่ยง."
 ];for(const text of cases){const {tokens,ctx}=source(text), measured=parser.withSourceCertificate(ctx),reference=parser(ctx),n=tokens.length;
  const cert=measured.sourceCertificate!;expect(cert.supported,text).toBe(true);
  const row=cert.rows.find(r=>r.id==="time.independent-slot-union")!;
  const starts=Array(n+1).fill(0) as number[],ends=starts.slice();
  for(let i=0;i<n;i++)for(let j=i+1;j<=n;j++){
   const found=measured.at(standingTime,i,j).length;starts[i]+=found;ends[j]+=found;
   expect(reference.at(standingTime,i,j).length).toBe(found);
  }
  expect(Math.max(...starts),text).toBeLessThanOrEqual(Number(row.rightBucket));
  expect(Math.max(...ends),text).toBeLessThanOrEqual(Number(row.leftBucket));
  expect(measured.best(completedUtterance),text).toBeDefined();
  expect(measured.best(completedUtterance)?.score).toBe(reference.best(completedUtterance)?.score);
 }
});
