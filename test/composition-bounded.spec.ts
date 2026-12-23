import {disjointUnion,mappedLexical,readMatched,functionalSource,lexicalVocabulary,tokenText} from "../src/composition/bounded";
import {it,expect} from "vitest";
import {sourceRegion,isOneOf,is,agree,unary,binary,port,lexeme,compileGrammar} from "../src/composition/kernel";
import {boundedPort,oneOf,original,observedScalar,tokenOccurrence,slot,deriveBinary,deriveUnary,fromLeft,fromRight,literal,lexicalFact,checkBoundedGrammar,compileBoundedGrammar} from "../src/composition/bounded";
const one=oneOf(true),role=oneOf("active","other"),o=original(),q=original();
it("certifies a true source diagonal independently of lexical candidate population; selected result is still deferred",()=>{
 const value=observedScalar("number");
 const left=boundedPort<{owner:object;role:string},string>("l",{owner:value,role},{lexical:"unit"});
 const right=boundedPort<{owner:object},number>("r",{owner:value},{lexical:"unit"});
 const out=boundedPort<{owner:object},string>("j",{owner:value});
 let calls=0;
 const r=deriveBinary({id:"same",left,right,out,unify:[agree(slot(left,"owner"),slot(right,"owner"))],assign:{owner:fromLeft("owner")},
   selectedInputs:"both",realize:(_f,l,r)=>{calls++;return l.value+":"+r.value;}});
 const g=compileBoundedGrammar({lexicalPorts:[left,right],phraseRules:[r]});
 expect(g.certificate.rows[0]).toMatchObject({leftBucket:"2",rightBucket:"1",issues:[]});
 const people=Array.from({length:31},(_,i)=>({privatePayload:["never expose",i]}));
 const facts=people.flatMap((owner,i)=>[lexicalFact(left,0,1,{owner:i as any,role:"active"},owner,"v"+i),lexicalFact(right,1,2,{owner:i as any},owner,i)]);
 const c=g.parse(2,facts,[out]);expect(c.metrics.binaryAttempts).toBe(31);const all=c.at(out,0,2);
 expect(all).toHaveLength(31);expect(calls).toBe(0);expect(all.map(x=>x.value).sort()).toEqual(people.map((_,i)=>"v"+i+":"+i).sort());
 expect(Reflect.ownKeys(all[0].proof.kind==="binary"?all[0].proof.left.port:{})).not.toContain("privatePayload");
});
it("rejects many-to-many even with an exact key if another dimension or either remote endpoint still varies on both sides",()=>{
 const p=boundedPort<{owner:object;unbound:object},string>("p",{owner:o,unbound:q},{lexical:"unit"});
 const out=boundedPort<{yes:boolean},string>("out",{yes:one});
 const r=deriveBinary({id:"cross",left:p,right:p,out,unify:[agree(slot(p,"owner"),slot(p,"owner"))],assign:{yes:literal(true)},
   selectedInputs:"both",realize:(_f,l,r)=>l.value+r.value});
 expect(()=>compileBoundedGrammar({lexicalPorts:[p],phraseRules:[r]})).toThrow(/both actual endpoint.key buckets may multiply/);
 const span=boundedPort<{owner:object},string>("span",{owner:o},{lexical:"span"});
 const mixed=deriveBinary({id:"cross-spans",left:span,right:span,out,unify:[agree(slot(span,"owner"),slot(span,"owner"))],assign:{yes:literal(true)},selectedInputs:"both",realize:(_f,l,r)=>l.value+r.value});
 expect(checkBoundedGrammar({lexicalPorts:[span],phraseRules:[mixed]}).rows[0]).toMatchObject({leftBucket:"unbounded",rightBucket:"unbounded"});
});
it("rejects an unrestricted active callback, lexical origin substitution, hidden slots and a same-width cycle",()=>{
 const p=boundedPort<{owner:object;role:string},number>("p",{owner:o,role},{lexical:"unit"}),out=boundedPort<{owner:object},number>("o",{owner:o});
 const bad=unary({id:"can-see-anything",input:p,out,apply:(_x)=>({owner:{history:[]}}),realize:()=>42});
 const good=deriveUnary({id:"project",input:p,out,assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_f,l)=>l.value});
 const loop=deriveUnary({id:"loop",input:out,out,assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_f,l)=>l.value});
 const cert=checkBoundedGrammar({lexicalPorts:[p],phraseRules:[bad,loop]});expect(cert.supported).toBe(false);expect(cert.rows[0].issues.join(" ")).toMatch(/not an engine-owned/);expect(cert.nullableCycles).toContain("o");
 const g=compileBoundedGrammar({lexicalPorts:[p],phraseRules:[good]}),src={};
 expect(()=>g.parse(1,[lexicalFact(p,0,1,{owner:{},role:"active"},src,42)])).toThrow(/not the licensed/);
 expect(()=>g.parse(1,[lexicalFact(p,0,1,{owner:src,role:"undeclared"},src,42)])).toThrow(/outside declared/);
 expect(()=>g.parse(2,[lexicalFact(p,0,2,{owner:src,role:"active"},src,42)])).toThrow(/one original token/);
 expect(()=>g.parse(1,[lexicalFact(p,0,1,{owner:src,role:"active",history:[1]} as any,src,42)])).toThrow(/Unexpected/);
 const raw=port<any>("raw",()=>"foo");
 expect(()=>compileBoundedGrammar({lexicalPorts:[raw],phraseRules:[]})).toThrow(/undeclared active value/);
});
it("bounds remote span multiplicity structurally by an anchored progressive recursion, not an arbitrary maximum",()=>{
 const unit=boundedPort<{yes:boolean},number>("unit",{yes:one},{lexical:"unit"}),seq=boundedPort<{yes:boolean},number>("seq",{yes:one});
 const launch=deriveUnary({id:"launch",input:unit,out:seq,atStart:true,assign:{yes:fromLeft("yes")},selectedInputs:"left",realize:(_f,a)=>a.value});
 const append=deriveBinary({id:"append",left:seq,right:unit,out:seq,atStart:true,assign:{yes:literal(true)},selectedInputs:"both",realize:(_f,a,b)=>a.value+b.value});
 const g=compileBoundedGrammar({lexicalPorts:[unit],phraseRules:[launch,append]});
 expect(g.certificate.rows[1]).toMatchObject({leftBucket:"1",rightBucket:"1"});
 for(const n of [2,4,8,16,32]){
   const c=g.parse(n,Array.from({length:n},(_,i)=>lexicalFact(unit,i,i+1,{yes:true},{},1)),[seq]);
   expect(c.best(seq)?.value).toBe(n);expect(c.metrics.binaryAttempts).toBe(n-1);
 }
});

it("rejects reopening an unanchored recursive suffix at every rooted prefix end even though each local join bucket is one",()=>{
 const group=(name:string,unit=false)=>boundedPort<{yes:boolean},number>(name,{yes:one},unit?{lexical:"unit"}:undefined);
 const t=group("unit",true),prefix=group("prefix"),suffix=group("suffix"),root=group("root");
 const start=(id:string,out:typeof t,anchored=false)=>deriveUnary({id,input:t,out,...(anchored?{atStart:true as const}:{}),assign:{yes:fromLeft("yes")},selectedInputs:"left",realize:(_f,x)=>x.value});
 const chain=(id:string,l:typeof t,r:typeof t,out:typeof t,atStart=false)=>deriveBinary({id,left:l,right:r,out,...(atStart?{atStart:true as const}:{}),assign:{yes:literal(true)},selectedInputs:"both",realize:(_f,a,b)=>a.value+b.value});
 const spec={lexicalPorts:[t],phraseRules:[start("p",prefix,true),chain("pp",prefix,t,prefix,true),start("s",suffix),chain("ss",suffix,t,suffix),chain("end",prefix,suffix,root,true)]};
 const cert=checkBoundedGrammar(spec);expect(cert.rows.every(r=>r.issues.length===0)).toBe(true);
 expect(cert.unboundedExtents).toContain("suffix");expect(cert.supported).toBe(false);
 expect(()=>compileBoundedGrammar(spec)).toThrow(/unbounded recursive extent/);
});
it("certifies acyclic variable source extent only via the actual functional lexical anchor",()=>{
 const head=boundedPort<{yes:boolean},number>("head",{yes:one},{lexical:"unit"});
 const amount=boundedPort<{owner:object},number>("amount",{owner:o},{lexical:"span"});
 const closed=boundedPort<{owner:object},number>("closed",{owner:o});
 const bind=deriveBinary({id:"bind",left:head,right:amount,out:closed,assign:{owner:fromRight("owner")},selectedInputs:"right",realize:(_f,_h,a)=>a.value});
 const report=compileBoundedGrammar({lexicalPorts:[head,amount],phraseRules:[bind]}).certificate;
 expect(report.global.find(x=>x.port==="closed")?.via).toMatch(/acyclic original-source incidence/);
});

it("does not equate a reused dictionary object at different authored occurrences or propagate unbounded endpoint ambiguity",()=>{
 const p=boundedPort<{owner:object},number>("p",{owner:o},{lexical:"unit"});
 const out=boundedPort<{yes:boolean},number>("o",{yes:one});
 const same=deriveBinary({id:"identity",left:p,right:p,out,unify:[agree(slot(p,"owner"),slot(p,"owner"))],assign:{yes:literal(true)},selectedInputs:"none",realize:()=>1});
 const src={},c=compileBoundedGrammar({lexicalPorts:[p],phraseRules:[same]}).parse(2,[
  lexicalFact(p,0,1,{owner:src},src,1),lexicalFact(p,1,2,{owner:src},src,1)]);
 expect(c.best(out)).toBeUndefined();expect(c.metrics.binaryAttempts).toBe(0);
 for(const input of ["unit","span"] as const){
  const x=boundedPort<{owner:object},number>("source",{owner:o},{lexical:input});
  const unit=boundedPort<{yes:boolean},number>("token",{yes:one},{lexical:"unit"});
  const seq=boundedPort<{owner:object},number>("seq",{owner:o});
  const start=deriveUnary({id:"base",input:x,out:seq,atStart:true,assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_f,l)=>l.value});
  const next=deriveBinary({id:"next",left:seq,right:unit,out:seq,atStart:true,assign:{owner:fromLeft("owner")},selectedInputs:"both",realize:(_f,l,r)=>l.value+r.value});
  const report=checkBoundedGrammar({lexicalPorts:[x,unit],phraseRules:[start,next]});
  expect(report.rows.every(x=>x.issues.length===0)).toBe(true);expect(report.unboundedExtents).toContain("seq");
 }
});

it("derives width and both endpoint densities from genuine immutable lexical aliases, not arbitrary extent hints",()=>{
 const rows=[{t:["a"],v:1},{t:["a","b"],v:2},{t:["b"],v:3},{t:["a","b"],v:4},{t:["d","b"],v:5}];
 const vocab=lexicalVocabulary(rows,x=>x.t);
 expect(vocab).toMatchObject({maxWidth:2,perStart:3,perEnd:3});
 const p=boundedPort<{owner:object},number>("finite.orig",{owner:o},{lexical:vocab});
 const q=boundedPort<{owner:object},number>("arbitrary",{owner:o},{lexical:"span"});
 const out=boundedPort<{yes:boolean},number>("close",{yes:one});
 const rule=deriveBinary({id:"adjacent",left:p,right:q,out,assign:{yes:literal(true)},selectedInputs:"both",realize:(_f,a,b)=>a.value+b.value});
 const grammar=compileBoundedGrammar({lexicalPorts:[p,q],phraseRules:[rule]});
 expect(grammar.certificate.rows[0]).toMatchObject({leftBucket:"3",rightBucket:"unbounded"});
 const input=["a","b","tail"],matches=vocab.at(input,0),a=matches.find(m=>m.row.v===2)!,src={};
 const licensed=lexicalFact(p,a.start,a.end,{owner:a},a,a.row.v);
 const other=lexicalFact(q,2,3,{owner:src},src,3);
 expect(grammar.parse(3,[licensed,other],[out],input).best(out)?.value).toBe(5);
 expect(()=>grammar.parse(3,[licensed,other],[out],input.slice())).toThrow(/token vector/);
 expect(()=>grammar.parse(3,[{...licensed,end:1}],[out],input)).toThrow(/extent/);
 expect(()=>grammar.parse(3,[{...licensed,vocabularyMatch:{...a}}],[out],input)).toThrow(/Unlicensed/);
 expect(()=>grammar.parse(3,[licensed,licensed],[out],input)).toThrow(/Duplicate/);
 expect(()=>boundedPort("fake",{}, {lexical:{maxWidth:1,perStart:1,perEnd:1}})).toThrow(/Unlicensed lexical table/);
 expect(vocab.at(input,0)[0]).toBe(matches[0]);
});
it("separates genuine unit coordinate from a reading and uses authored preference without widening the active facet",()=>{
 const t=tokenOccurrence(),a=boundedPort<{owner:object},string>("head",{owner:t},{lexical:"unit"});
 const b=boundedPort<{owner:object},string>("amount",{owner:o},{lexical:"span"});
 const out=boundedPort<{own:object},string>("result",{own:t});
 const r=deriveBinary({id:"bind",left:a,right:b,out,assign:{own:fromLeft("owner")},selectedInputs:"both",realize:(_f,h,q)=>h.value+q.value});
 const g=compileBoundedGrammar({lexicalPorts:[a,b],phraseRules:[r]});
 expect(g.certificate.rows[0].leftBucket).toBe("1");
 const x={},y={},z={},entries=[lexicalFact(a,0,1,{owner:x},x,"authored",0,"0"),lexicalFact(a,0,1,{owner:y},y,"normalized",0,"1")],amount=lexicalFact(b,1,2,{owner:z},z," NP");
 for(const e of [entries,entries.slice().reverse()])expect(g.parse(2,[...e,amount],[out]).best(out)?.value).toBe("authored NP");
});

it("proves monotone open-role filling in either order from original slot equations without registering permutations",()=>{
 const bit=oneOf(false,true),origin=tokenOccurrence();
 const head=boundedPort<{owner:object},string>("source.head",{owner:origin},{lexical:"unit"});
 const quantity=boundedPort<{owner:object},string>("source.quantity",{owner:o},{lexical:"span"});
 const route=boundedPort<{yes:boolean},string>("source.route",{yes:one},{lexical:"unit"});
 const act=boundedPort<{owner:object;measured:boolean;routed:boolean},string>("Action",{owner:origin,measured:bit,routed:bit});
 const seed=deriveUnary({id:"seed",input:head,out:act,assign:{owner:fromLeft("owner"),measured:literal(false),routed:literal(false)},selectedInputs:"left",realize:(_f,h)=>h.value});
 const amount=deriveBinary({id:"amount",left:act,right:quantity,out:act,leftRequires:[is(slot(act,"measured"),false)],assign:{owner:fromLeft("owner"),measured:literal(true),routed:fromLeft("routed")},selectedInputs:"both",realize:(_f,a,q)=>a.value+q.value});
 const withRoute=deriveBinary({id:"route",left:act,right:route,out:act,leftRequires:[is(slot(act,"routed"),false)],assign:{owner:fromLeft("owner"),measured:fromLeft("measured"),routed:literal(true)},selectedInputs:"both",realize:(_f,a,q)=>a.value+q.value});
 const g={lexicalPorts:[head,quantity,route],phraseRules:[seed,amount,withRoute]},c=compileBoundedGrammar(g);
 expect(c.certificate.global.find(x=>x.port==="Action")?.via).toMatch(/finite-height/);
 expect(c.certificate.rows[1].leftBucket).not.toBe("unbounded");
 for(const order of [true,false]){const src={},q={},i=order?2:1,j=order?1:3;
   const spans=[lexicalFact(head,0,1,{owner:src},src,"H"),lexicalFact(quantity,i,i+2,{owner:q},q,"Q"),lexicalFact(route,j,j+1,{yes:true},{},"R")];
   expect(c.parse(4,spans,[act]).best(act)?.value).toBe(order?"HRQ":"HQR");
 }
 const reset=deriveBinary({id:"reset",left:act,right:route,out:act,assign:{owner:fromLeft("owner"),measured:literal(false),routed:literal(false)},selectedInputs:"left",realize:(_f,a)=>a.value});
 expect(checkBoundedGrammar({...g,phraseRules:[...g.phraseRules,reset]}).supported).toBe(false);
});

it("issues one original functional span per start without asserting a width or per-end bound",()=>{
 const a=boundedPort<{o:object},number>("arbitrary-left",{o},{lexical:"span"});
 const v=functionalSource<string,number>((input,start)=>input[start]==="numeral"?{row:start,end:input.length}:undefined);
 const b=boundedPort<{o:object},number>("original-one-per-start",{o},{lexical:v});
 const out=boundedPort<{yes:boolean},number>("closed",{yes:one});
 const make=(left:typeof a,right:typeof a)=>deriveBinary({id:"original",left,right,out,assign:{yes:literal(true)},selectedInputs:"both",realize:(_f,x,y)=>x.value+y.value});
 const g=compileBoundedGrammar({lexicalPorts:[a,b],phraseRules:[make(a,b)]});
 expect(g.certificate.rows[0]).toMatchObject({leftBucket:"unbounded",rightBucket:"1"});
 expect(checkBoundedGrammar({lexicalPorts:[a,b],phraseRules:[make(b,a)]}).supported).toBe(false);
 const input=["take","numeral","unit","period"],m=v.at(input,1)!,x={};
 expect(m).toBe(v.at(input,1));expect(g.parse(4,[lexicalFact(a,0,1,{o:x},x,1),lexicalFact(b,m.start,m.end,{o:m},m,2)],[out],input).best(out)?.value).toBe(3);
 expect(()=>g.parse(4,[lexicalFact(b,m.start,m.end,{o:m},m,2),lexicalFact(b,m.start,m.end,{o:m},m,3)],[out],input)).toThrow(/Duplicate/);
});
it("cannot reuse an originally genuine vocabulary receipt with changed source text at an interior position",()=>{
 type T={lower:string};const v=lexicalVocabulary([{words:["a","b","c"]}],x=>x.words,tokenText<T>("lower"));
 const p=boundedPort<{},number>("leaf",{},{lexical:v}),g=compileBoundedGrammar({lexicalPorts:[p],phraseRules:[]}),tokens=[{lower:"a"},{lower:"b"},{lower:"c"}];
 const m=v.at(tokens,0)[0],fact=lexicalFact(p,0,3,{},m,1);tokens[1].lower="d";
 expect(()=>g.parse(3,[fact],[p],tokens)).toThrow(/Unlicensed vocabulary occurrence/);
});

it("derives true oriented posting multiplicity through both original compound-argument orders",()=>{
 const fn=functionalSource<string,number>((input,i)=>input[i]==="from"?{end:input.length-1,row:42}:undefined);
 const word=lexicalVocabulary([{t:["now"],v:1},{t:["now","here"],v:2}],x=>x.t);
 const a=boundedPort<{o:object},number>("original",{o},{lexical:fn}),b=boundedPort<{o:object},number>("phrase",{o},{lexical:word});
 const compound=boundedPort<{o:object},number>("compound",{o}),raw=boundedPort<{o:object},number>("main",{o},{lexical:"span"});
 const out=boundedPort<{yes:boolean},number>("done",{yes:one});
 const seq=(id:string,l:typeof a,r:typeof a)=>deriveBinary({id,left:l,right:r,out:compound,assign:{o:fromLeft("o")},selectedInputs:"both",realize:(_f,x,y)=>x.value+y.value});
 const bind=deriveBinary({id:"bind",left:raw,right:compound,out,assign:{yes:literal(true)},selectedInputs:"both",realize:(_f,l,r)=>l.value+r.value});
 const g=compileBoundedGrammar({lexicalPorts:[a,b,raw],phraseRules:[seq("ab",a,b),seq("ba",b,a),bind]});
 expect(g.certificate.rows[2]).toMatchObject({leftBucket:"unbounded",rightBucket:"4"});
 const input=["owner","from","now"],x={},m=fn.at(input,1)!,n=word.at(input,2)[0];
 const chart=g.parse(3,[lexicalFact(raw,0,1,{o:x},x,1),lexicalFact(a,1,2,{o:m},m,42),lexicalFact(b,2,3,{o:n},n,1)],[out],input);
 expect(chart.best(out)?.value).toBe(44);
});

it("retains the actual registered alias row and refuses substituting another true same-surface reading",()=>{
 const rows=[{t:["A"],code:"authored"},{t:["A"],code:"fallback"}],table=lexicalVocabulary(rows,r=>r.t);
 const opts=mappedLexical(table,(m,ctx:{tokens:readonly string[]},origin:{})=>({facet:{o:origin},value:m.row.code,preference:m.row.code}));
 const p=boundedPort<{o:object},string>("actual-row",{o},opts),g=compileBoundedGrammar({lexicalPorts:[p],phraseRules:[]});
 const tokens=["A"],ctx={tokens},origin={},[a,b]=table.at(tokens,0),x=readMatched(p,a,ctx,origin),y=readMatched(p,b,ctx,origin);
 const chart=g.parse(1,[x,y],[p],tokens,ctx);
 expect(chart.at(p,0,1).map(v=>v.value).sort()).toEqual(["authored","fallback"]);
 const proof=chart.best(p)!.proof;expect(proof.kind==="lexical"&&proof.vocabularyMatch).toBe(a);
 for(const forged of [{...x,selectedResult:y.selectedResult},{...x,value:y.value},{...x,vocabularyMatch:b},{...x,preference:"X"}])
   expect(()=>g.parse(1,[forged],[p],tokens,ctx)).toThrow(/Substituted registered lexical row/);
 expect(()=>g.parse(1,[x],[p],tokens,{tokens})).toThrow(/issuer context/);
});

it("checks a finite membership set on one installed operator category",()=>{
 const k=oneOf("and","or","then"),x=boundedPort<{k:string},string>("c",{k},{lexical:"unit"}),out=boundedPort<{yes:boolean},string>("result",{yes:one});
 const select=deriveUnary({id:"relation",input:x,out,requires:[isOneOf(slot(x,"k"),"and","then")],assign:{yes:literal(true)},selectedInputs:"left",realize:(_f,d)=>d.value});
 const g=compileBoundedGrammar({lexicalPorts:[x],phraseRules:[select]});for(const v of ["and","or","then"])
  expect(g.parse(1,[lexicalFact(x,0,1,{k:v},{},v)],[out]).best(out)?.value).toBe(v==="or"?undefined:v);
 const forged=deriveUnary({id:"wrong",input:x,out,requires:[isOneOf(slot(x,"k"),"foreign")],assign:{yes:literal(true)},selectedInputs:"none",realize:()=>""});
 expect(checkBoundedGrammar({lexicalPorts:[x],phraseRules:[forged]}).supported).toBe(false);
});

it("certifies a local left spine at actual registered internal boundaries, never at every word or a different delimiter",()=>{
 const t=boundedPort<{},string>("unit",{},{lexical:"unit"}),boundary=boundedPort<{},string>("stop",{},{lexical:"unit"}),seq=boundedPort<{},string>("local",{});
 const start=deriveUnary({id:"open",input:t,out:seq,fromBoundary:boundary,assign:{},selectedInputs:"left",realize:(_f,x)=>x.value});
 const append=deriveBinary({id:"extend",left:seq,right:t,out:seq,fromBoundary:boundary,assign:{},selectedInputs:"both",realize:(_f,x,y)=>x.value+y.value});
 const {parse,certificate}=compileBoundedGrammar({lexicalPorts:[t,boundary],phraseRules:[start,append]});
 expect(certificate.global.find(x=>x.port==="local")?.via).toMatch(/partition/);
 for(const n of [2,4,8,16,32]){const fs=[];for(let i=0;i<2*n+1;i++)
  fs.push(i===n?lexicalFact(boundary,i,i+1,{},{},";"):lexicalFact(t,i,i+1,{},{},"x"));
  const c=parse(2*n+1,fs);expect(c.at(seq,n+1,2*n+1)[0].value).toBe("x".repeat(n));
  expect(c.at(seq,n+2,2*n+1)).toHaveLength(0);expect(c.at(seq,0,2*n+1)).toHaveLength(0);expect(c.metrics.binaryAttempts).toBe(2*(n-1));
 }
});

it("merges orthogonal selected roles using one registered relation and derives a true monotone-height bound",()=>{
 const bits=oneOf(true,false),S={a:bits,b:bits,c:bits};
 type V={a:boolean;b:boolean;c:boolean};
 const atom=boundedPort<V,string>("atoms",S,{lexical:"unit"}),merged=boundedPort<V,string>("orthogonal",S);
 const source=deriveUnary({id:"seeds",input:atom,out:merged,assign:{a:fromLeft("a"),b:fromLeft("b"),c:fromLeft("c")},selectedInputs:"left",realize:(_f,v)=>v.value});
 const join=disjointUnion({id:"orthogonal role union",port:merged,selectedInputs:"both",realize:(_f,a,b)=>a.value+b.value});
 const spec={lexicalPorts:[atom],phraseRules:[source,join]},g=compileBoundedGrammar(spec);
 expect(g.certificate.global.find(x=>x.port==="orthogonal")?.via).toMatch(/W=3/);
 for(const text of ["abc","bca","cab","aa","aba","abca"]){
   const facts=Array.from(text,(v,i)=>lexicalFact(atom,i,i+1,{a:v==="a",b:v==="b",c:v==="c"},{},v));
   const c=g.parse(text.length,facts,[merged]);expect(c.best(merged)?.value).toBe(new Set(text).size===text.length?text:undefined);
 }
 const empty=lexicalFact(atom,0,1,{a:false,b:false,c:false},{},"_"),a=lexicalFact(atom,1,2,{a:true,b:false,c:false},{},"a");
 expect(g.parse(2,[empty,a],[merged]).best(merged)).toBeUndefined();
 const reset=deriveBinary({id:"forgets original incidence",left:merged,right:atom,out:merged,assign:{a:literal(false),b:literal(false),c:literal(true)},selectedInputs:"left",realize:(_f,a)=>a.value});
 expect(checkBoundedGrammar({...spec,phraseRules:[...spec.phraseRules,reset]}).supported).toBe(false);
});

it("distinguishes the one live prefix from multiple genuine closed nested source intervals at a shared endpoint",()=>{
 const t=boundedPort<{},number>("local-atom",{},{lexical:"span"}),sep=boundedPort<{},number>("hard",{},{lexical:"unit"}),br=boundedPort<{},number>("enclosure",{},{lexical:"span"});
 const open=boundedPort<{},number>("ongoing",{}),through=boundedPort<{},number>("prefix-or-closed",{}),closed=boundedPort<{},number>("sealed",{});
 const index=sourceRegion(sep,br),rules=[[open,index.prefix],[through,index.through],[closed,index.exact]] as const;
 const spec={lexicalPorts:[t,sep,br],phraseRules:rules.map(([out,fromRegion])=>deriveUnary({id:"licensed:"+out.id,input:t,out,fromRegion,assign:{},selectedInputs:"left",realize:(_f,d)=>d.value}))};
 const g=compileBoundedGrammar(spec),f=[];for(let i=0;i<8;i++)for(let j=i+1;j<=8;j++)f.push(lexicalFact(t,i,j,{},{},j-i));
 for(const [i,j] of [[2,7],[4,7]])f.push(lexicalFact(br,i,j,{},{},1));
 const c=g.parse(8,f);
 expect(c.at(open,0,7).length).toBe(1);expect(c.at(open,2,7).length).toBe(0);expect(c.at(open,4,6).length).toBe(1);
 expect(c.at(closed,2,7).length).toBe(1);expect(c.at(closed,4,7).length).toBe(1);
 expect(c.at(through,2,6)).toHaveLength(0);expect(c.at(through,1,7)).toHaveLength(0);
});
