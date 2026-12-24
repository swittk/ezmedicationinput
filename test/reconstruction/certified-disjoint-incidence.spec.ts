import {it,expect} from "vitest";
import {boundedPort,checkBoundedGrammar,compileBoundedGrammar,deriveUnary,disjointUnion,functionalSource,lexicalFact,literal,oneOf} from "../../src/composition/bounded";
import {install,families} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
function schema(share:boolean,endOf:(a:readonly string[],i:number)=>number=(_a,i)=>i+1){
 const source=functionalSource<string,string>((a,i)=>({end:endOf(a,i),row:a[i]})),p=(id:string)=>boundedPort<{},string>(id,{}, {lexical:source});
 const x=p("genuine-x"),y=p("genuine-y"),t=boundedPort<{},string>("literal-time",{}, {lexical:"unit"});
 const flag=oneOf(false,true),g=boundedPort<{a:boolean;b:boolean;c:boolean},string>("syntactic-features",{a:flag,b:flag,c:flag});
 const seed=(input:typeof x,a:boolean,b:boolean,c:boolean)=>deriveUnary({id:"from-"+input.id,input,out:g,assign:{a:literal(a),b:literal(b),c:literal(c)},selectedInputs:"left",realize:(_f,s)=>s.value});
 return {source,x,y,t,g,registry:{lexicalPorts:[x,y,t],phraseRules:[seed(x,true,false,true),seed(y,false,true,share),seed(t,false,true,false),
 disjointUnion({id:"union",port:g,selectedInputs:"both",realize:(_f,l,r)=>l.value+r.value})]}};
}
it("certifies one variable pivot only for mutually incompatible actual occupied supports",()=>{
 const yes=checkBoundedGrammar(schema(true).registry);expect(yes.supported).toBe(true);
 expect(yes.disjointExtentEvidence.find(x=>x.port==="syntactic-features")?.variableAtoms).toHaveLength(2);
 const no=checkBoundedGrammar(schema(false).registry);expect(no.supported).toBe(false);
 expect(no.rows.find(r=>r.id==="union")?.issues.join(" ")).toMatch(/pivot/);
});
it("indexes only observed role sets and never visits incompatible pivot rows on long inputs",()=>{
 const {registry,source,x,y,t,g}=schema(true),grammar=compileBoundedGrammar(registry);
 for(const n of [4,16,64]){const tokens=Array.from({length:n+1},(_,i)=>String(i)),facts=tokens.slice(0,n).map((_s,i)=>{
   const p=i%2?y:x,match=source.at(tokens,i)!;return lexicalFact(p,i,i+1,{},match,i%2?"B":"A");});
   const r=grammar.parse(n,facts,undefined,tokens);expect(r.metrics.binaryAttempts).toBe(0);
   expect(r.metrics.supportSetComparisons).toBe(n-1);
   const right=lexicalFact(t,n,n+1,{},tokens as object,"T"),q=grammar.parse(n+1,[...facts,right],undefined,tokens);
   // Last seed on even n has b,c; only genuine disjoint A+T receives a time.
   expect(q.at(g,n-1,n+1)).toHaveLength(0);
   const one=grammar.parse(2,[lexicalFact(x,0,1,{},source.at(tokens,0)!,"A"),lexicalFact(t,1,2,{},tokens as object,"T")],undefined,tokens);
   expect(one.best(g)?.value).toBe("AT");expect(one.metrics.binaryAttempts).toBe(1);
 }
});
it("refuses a whole crowded incompatible posting with one mask compare and keeps every legal origin",()=>{
 for(const n of [8,32,128]){const tokens=Array.from({length:n+1},(_,i)=>String(i));
  const {registry,source,x,y,t,g}=schema(true,(_a,i)=>i<n?n:i+1),grammar=compileBoundedGrammar(registry);
  const left=tokens.slice(0,n).map((_s,i)=>lexicalFact(x,i,n,{},source.at(tokens,i)!,"left"+i));
  const other=lexicalFact(y,n,n+1,{},source.at(tokens,n)!,"closed");
  const rejected=grammar.parse(n+1,[...left,other],undefined,tokens);
  expect(rejected.metrics.binaryAttempts).toBe(0);expect(rejected.metrics.supportSetComparisons).toBe(1);
  const accepted=grammar.parse(n+1,[...left,lexicalFact(t,n,n+1,{},tokens as object,"T")],undefined,tokens);
  expect(accepted.metrics.binaryAttempts).toBe(n);expect(accepted.metrics.supportSetComparisons).toBe(1);
  for(let i=0;i<n;i++)expect(accepted.at(g,i,n+1)[0].value).toBe("left"+i+"T");
 }
});
it("proves input bounds through one authentic installed source tape without parsing to estimate them",()=>{
 const parser=install(families,[completedUtterance]);
 function inspect(raw:string){const tokens=tokenize(raw,{}),ctx={state:new ParserState(raw,tokens),tokens,limit:tokens.length,dateSpans:[]};
  const run=parser.withSourceCertificate(ctx),cert=run.sourceCertificate!;
  expect(cert.supported).toBe(true);expect(run.best(completedUtterance)).toBeDefined();
  const row=cert.rows.find(r=>r.id==="time.independent-slot-union")!;
  return {factor:Number(row.pairFactor),work:row.disjointWork,e:cert.disjointExtentEvidence.find(x=>x.port==="time.standing-valences"&&x.direction==="start")!};}
 expect(inspect("Take 2 tablets.").factor).toBe(0);
 const multi=inspect("Take 1 tablet at 08:00 once daily on Monday for 5 days.");expect(multi.e.nonemptyConfigurations).toBe(15);
 const original=inspect("Take 2 tablets daily, maximum 3 tablets per day.");
 const long=inspect("Take 2 tablets daily, maximum 3 "+"of ".repeat(120)+"tablets per day.");
 expect(original.e.variableAtoms).toHaveLength(1);expect(long.factor).toBe(original.factor);
 // The repeated partitive cannot introduce another timing role. The
 // original cadence is the only fixed-side posting compatible with the
 // variable maximum; a side-independent aggregate factor need not be 16.
 expect(original.work).toMatchObject({sourceSafeRows:1,charge:"leftRows+rightRows"});
 expect(long.work).toEqual(original.work);
});
