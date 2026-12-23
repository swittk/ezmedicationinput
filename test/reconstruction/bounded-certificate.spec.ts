import {expect,it} from "vitest";
import {agree,unary,type Port} from "../../src/composition/kernel";
import {boundedPort,checkBoundedGrammar,compileBoundedGrammar,disjointUnion,deriveBinary,deriveUnary,fromLeft,lexicalFact,literal,oneOf,original,slot} from "../../src/composition/bounded";
type Tag={t:"unit"};
const tag=oneOf("unit");
const p=(id:string,lexical?:"unit"|"span")=>boundedPort<Tag,string>(id,{t:tag},lexical?{lexical}:undefined);
const copy=(id:string,input:Port<Tag,string>,out:Port<Tag,string>,atStart?:boolean)=>deriveUnary({
  id,input,out,atStart,assign:{t:fromLeft("t")},selectedInputs:"left",realize:(_v,a)=>a.value});
const join=(id:string,left:Port<Tag,string>,right:Port<Tag,string>,out:Port<Tag,string>)=>deriveBinary({
  id,left,right,out,assign:{t:literal("unit")},selectedInputs:"both",realize:(_v,a,b)=>a.value+b.value});
it("rejects an independently reopenable productive suffix even if every individual posting certificate passes",()=>{
  const t=p("ref.source","unit"),a=p("ref.prefix"),b=p("ref.suffix"),root=p("ref.whole");
  const g={lexicalPorts:[t],phraseRules:[copy("prefix-origin",t,a,true),copy("suffix-origin",t,b),
    join("extend-anchored",a,t,a),join("extend-unanchored",b,t,b),join("adjacent-halves",a,b,root)]};
  // From one source reading per input token, every [i,j] was produced even demanding only the final root.
  // Without a globally bounded extent the sum is N(N+1)/2 despite unit-cost partner buckets.
  expect(checkBoundedGrammar(g).supported).toBe(false);
  expect(()=>compileBoundedGrammar(g)).toThrow();
});
it.each(["unit","span"] as const)("rejects uncertified original-source population at an anchored endpoint (%s)",width=>{
  const provenance=original();
  const heads=boundedPort<{owner:object},string>("audit.head",{owner:provenance},{lexical:width});
  const tokens=p("audit.tail","unit"),body=boundedPort<{owner:object},string>("audit.reading",{owner:provenance});
  const g={lexicalPorts:[heads,tokens],phraseRules:[
    deriveUnary({id:"from-first",atStart:true,input:heads,out:body,assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_v,a)=>a.value}),
    deriveBinary({id:"retain-original",left:body,right:tokens,out:body,assign:{owner:fromLeft("owner")},selectedInputs:"both",realize:(_v,a,b)=>a.value+b.value})]};
  // A legitimate provider can offer N distinct original analyses on the same first unit, or
  // one original span at each [0,1]..[0,N]. Together with N-1 literal tails these cost only 2N-1
  // source facts but carrying each original source through all later endpoints is quadratic.
  // No new owner, timing, fixture-specific branch or fabricated lexical record is necessary.
  expect(checkBoundedGrammar(g).supported).toBe(false);
  expect(()=>compileBoundedGrammar(g)).toThrow();
});
it("rejects a same-key variable-extent product and a nullable cycle at registration",()=>{
  const a=p("a","span"),b=p("b","span"),x=p("x");
  const linked=deriveBinary({id:"identical-but-unbounded",left:a,right:b,out:x,unify:[agree(slot(a,"t"),slot(b,"t"))],
    assign:{t:fromLeft("t")},selectedInputs:"both",realize:(_f,a,b)=>a.value+b.value});
  expect(()=>compileBoundedGrammar({lexicalPorts:[a,b],phraseRules:[linked]})).toThrow();
  expect(()=>compileBoundedGrammar({lexicalPorts:[a],phraseRules:[copy("accept",a,x),copy("again",x,x)]})).toThrow();
});
it("independent legal registered family packs hidden readings, chooses by score, and never realizes them for admission",()=>{
  let realized=0;const t=p("sample.unit","unit"),n=p("sample.nominal","span"),o=p("sample.product");
  const shell=deriveBinary({id:"original-adjacency",left:t,right:n,out:o,assign:{t:literal("unit")},
    selectedInputs:"both",realize:(_v,left,right)=>{realized++;return left.value+"="+right.value;}});
  const g=compileBoundedGrammar({lexicalPorts:[t,n],phraseRules:[shell]});
  const s={position:0},a={meaning:"first"},b={meaning:"second"},facet:Tag={t:"unit"};
  const r=g.parse(3,[lexicalFact(t,0,1,facet,s,"x"),lexicalFact(n,1,3,facet,a,"A",-1),lexicalFact(n,1,3,facet,b,"B",4)],[o]);
  expect(realized).toBe(0);const selected=r.best(o)!;
  expect(selected.value).toBe("x=B");expect(realized).toBe(1);expect(selected.proof.kind).toBe("binary");
  if(selected.proof.kind==="binary")expect(selected.proof.right.supports.length).toBe(2);
});
it("rejects a source-supplied hidden axis, fabricated owner and unrestricted callbacks",()=>{
  const d=original(),a=boundedPort<{o:object},string>("object",{o:d},{lexical:"unit"}),ss={name:"real"};
  const g=compileBoundedGrammar({lexicalPorts:[a],phraseRules:[]});
  expect(()=>g.parse(1,[lexicalFact(a,0,1,{o:{name:"real"}},ss,"value")])).toThrow();
  expect(()=>g.parse(1,[lexicalFact(a,0,1,Object.assign({o:ss},{hidden:["accumulated"]}),ss,"value")])).toThrow();
  const result=p("result");const arbitrary=unary({id:"hidden-admission",input:a,out:result,apply:()=>({t:"unit" as const}),realize:()=>""});
  expect(()=>compileBoundedGrammar({lexicalPorts:[a],phraseRules:[arbitrary]})).toThrow();
});

it("treats a primitive witness as unavailable after any real union, not an independently occupiable role",()=>{
 const flag=oneOf(false,true),a=boundedPort<{},string>("witness.left",{},{lexical:"unit"}),b=boundedPort<{},string>("witness.right",{},{lexical:"unit"});
 const v=boundedPort<{x:boolean;y:boolean;point:boolean},string>("elementary.features",{x:flag,y:flag,point:flag});
 const seed=(q:typeof a,x:boolean,point:boolean,id:string)=>deriveUnary({id,input:q,out:v,assign:{x:literal(x),y:literal(!x),point:literal(point)},selectedInputs:"left",realize:(f,s)=>s.value+":"+String(f.point)});
 const union=disjointUnion({id:"point-discharged",port:v,originalOnly:["point"],selectedInputs:"both",realize:(f,l,r)=>l.value+r.value+":"+String(f.point)});
 const grammar=compileBoundedGrammar({lexicalPorts:[a,b],phraseRules:[seed(a,true,true,"genuine-point"),seed(b,false,false,"bound"),union]});
 const t=["x","y"],one=lexicalFact(a,0,1,{},t,"A"),two=lexicalFact(b,1,2,{},t,"B"),run=grammar.parse(2,[one,two],undefined,t);
 expect(run.at(v,0,1)[0].value).toBe("A:true");expect(run.at(v,0,2)[0].value).toBe("A:trueB:false:false");
 const duplicated=grammar.parse(2,[one,lexicalFact(a,1,2,{},t,"A")],undefined,t);expect(duplicated.at(v,0,2)).toHaveLength(0);
 expect(()=>disjointUnion({id:"no-roles",port:v,originalOnly:["x","y","point"],selectedInputs:"left",realize:(_f,l)=>l.value})).toThrow();
});
it("can exclude one joint finite reading without creating endpoint or incidence evidence",()=>{
 const layout={flag:oneOf(false,true)},a=boundedPort<{flag:boolean},string>("pair.a",layout,{lexical:"unit"}),b=boundedPort<{flag:boolean},string>("pair.b",layout,{lexical:"unit"}),c=p("pair.out");
 const spec={id:"pair.without-both",left:a,right:b,out:c,assign:{t:literal("unit")},selectedInputs:"both" as const,realize:()=>"pair"};
 const r=deriveBinary({...spec,excludes:{left:{flag:false},right:{flag:false}}}),grammar={phraseRules:[r],lexicalPorts:[a,b]};
 expect(checkBoundedGrammar(grammar).rows[0].finiteExclusionSteps).toBe(2);
 const parser=compileBoundedGrammar(grammar);
 for(const x of [false,true])for(const y of [false,true]){
   const chart=parser.parse(2,[lexicalFact(a,0,1,{flag:x},{},"a"),lexicalFact(b,1,2,{flag:y},{},"b")],[c]);
   expect(!!chart.best(c)).toBe(x||y);
 }
 expect(()=>deriveBinary({...spec,excludes:{left:{flag:"not-registered" as never},right:{flag:false}}})).toThrow(/finite slot/);
 const unbound=p("pair.unbound","span");
 const unproved=deriveBinary({id:"pair.unproved",left:unbound,right:unbound,out:c,excludes:{left:{t:"unit"},right:{t:"unit"}},assign:{t:literal("unit")},selectedInputs:"none",realize:()=>""});
 expect(checkBoundedGrammar({lexicalPorts:[unbound],phraseRules:[unproved]}).supported).toBe(false);
});
