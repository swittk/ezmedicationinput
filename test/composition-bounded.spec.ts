import {it,expect} from "vitest";
import {agree,unary,binary,port,lexeme,compileGrammar} from "../src/composition/kernel";
import {boundedPort,oneOf,original,slot,deriveBinary,deriveUnary,fromLeft,fromRight,literal,lexicalFact,checkBoundedGrammar,compileBoundedGrammar} from "../src/composition/bounded";
const one=oneOf(true),role=oneOf("active","other"),o=original(),q=original();
it("certifies a true source diagonal independently of lexical candidate population; selected result is still deferred",()=>{
 const left=boundedPort<{owner:object;role:string},string>("l",{owner:o,role},{lexical:"unit"});
 const right=boundedPort<{owner:object},number>("r",{owner:o},{lexical:"unit"});
 const out=boundedPort<{owner:object},string>("j",{owner:o});
 let calls=0;
 const r=deriveBinary({id:"same",left,right,out,unify:[agree(slot(left,"owner"),slot(right,"owner"))],assign:{owner:fromLeft("owner")},
   realize:(_f,l,r)=>{calls++;return l.value+":"+r.value;}});
 const g=compileBoundedGrammar({lexicalPorts:[left,right],phraseRules:[r]});
 expect(g.certificate.rows[0]).toMatchObject({leftBucket:"2",rightBucket:"1",issues:[]});
 const people=Array.from({length:31},(_,i)=>({privatePayload:["never expose",i]}));
 const facts=people.flatMap((owner,i)=>[lexicalFact(left,0,1,{owner,role:"active"},owner,"v"+i),lexicalFact(right,1,2,{owner},owner,i)]);
 const c=g.parse(2,facts,[out]);expect(c.metrics.binaryAttempts).toBe(31);const all=c.at(out,0,2);
 expect(all).toHaveLength(31);expect(calls).toBe(0);expect(all.map(x=>x.value).sort()).toEqual(people.map((_,i)=>"v"+i+":"+i).sort());
 expect(Reflect.ownKeys(all[0].proof.kind==="binary"?all[0].proof.left.port:{})).not.toContain("privatePayload");
});
it("rejects many-to-many even with an exact key if another dimension or either remote endpoint still varies on both sides",()=>{
 const p=boundedPort<{owner:object;unbound:object},string>("p",{owner:o,unbound:q},{lexical:"unit"});
 const out=boundedPort<{yes:boolean},string>("out",{yes:one});
 const r=deriveBinary({id:"cross",left:p,right:p,out,unify:[agree(slot(p,"owner"),slot(p,"owner"))],assign:{yes:literal(true)},
   realize:(_f,l,r)=>l.value+r.value});
 expect(()=>compileBoundedGrammar({lexicalPorts:[p],phraseRules:[r]})).toThrow(/both actual endpoint.key buckets may multiply/);
 const span=boundedPort<{owner:object},string>("span",{owner:o},{lexical:"span"});
 const mixed=deriveBinary({id:"cross-spans",left:span,right:span,out,unify:[agree(slot(span,"owner"),slot(span,"owner"))],assign:{yes:literal(true)},realize:(_f,l,r)=>l.value+r.value});
 expect(checkBoundedGrammar({lexicalPorts:[span],phraseRules:[mixed]}).rows[0]).toMatchObject({leftBucket:"unbounded",rightBucket:"unbounded"});
});
it("rejects an unrestricted active callback, lexical origin substitution, hidden slots and a same-width cycle",()=>{
 const p=boundedPort<{owner:object;role:string},number>("p",{owner:o,role},{lexical:"unit"}),out=boundedPort<{owner:object},number>("o",{owner:o});
 const bad=unary({id:"can-see-anything",input:p,out,apply:(_x)=>({owner:{history:[]}}),realize:()=>42});
 const good=deriveUnary({id:"project",input:p,out,assign:{owner:fromLeft("owner")},realize:(_f,l)=>l.value});
 const loop=deriveUnary({id:"loop",input:out,out,assign:{owner:fromLeft("owner")},realize:(_f,l)=>l.value});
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
 const launch=deriveUnary({id:"launch",input:unit,out:seq,atStart:true,assign:{yes:fromLeft("yes")},realize:(_f,a)=>a.value});
 const append=deriveBinary({id:"append",left:seq,right:unit,out:seq,atStart:true,assign:{yes:literal(true)},realize:(_f,a,b)=>a.value+b.value});
 const g=compileBoundedGrammar({lexicalPorts:[unit],phraseRules:[launch,append]});
 expect(g.certificate.rows[1]).toMatchObject({leftBucket:"1",rightBucket:"1"});
 for(const n of [2,4,8,16,32]){
   const c=g.parse(n,Array.from({length:n},(_,i)=>lexicalFact(unit,i,i+1,{yes:true},{},1)),[seq]);
   expect(c.best(seq)?.value).toBe(n);expect(c.metrics.binaryAttempts).toBe(n-1);
 }
});
