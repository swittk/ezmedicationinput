import {expect,it} from "vitest";
import {boundedPort,deriveBinary,deriveUnary,checkBoundedGrammar,literal,fromLeft,fromRight,slot,oneOf,original} from "../../src/composition/bounded";
import {lexicalVocabulary} from "../../src/composition/vocabulary";
import {is,isOneOf,same} from "../../src/composition/kernel";
// These are actual source tables rather than a user-specified budget. Two
// homographs at one starting token have different immutable original owners.
it("does not multiply duplicate derivations of an endpoint tuple or pretend a far daughter's owner is rooted here",()=>{
 const v=lexicalVocabulary(["x","x"],x=>[x]), z=lexicalVocabulary(["z"],x=>[x]),owner=original();
 const H=boundedPort<{owner:object},string>("c.head",{owner},{lexical:v});
 const M=boundedPort<{},string>("c.adjunct",{},{lexical:z});
 const N=boundedPort<{owner:object},string>("c.near",{owner}),F=boundedPort<{owner:object},string>("c.far",{owner});
 const whole=boundedPort<{},string>("c.output",{}),any=boundedPort<{},string>("c.input",{},{lexical:"span"});
 const rs=[deriveUnary({id:"literal-near",input:H,out:N,assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_v,h)=>h.value}),
 ...["one","two","three","four","five","six"].map(id=>deriveBinary({id:"near/"+id,left:H,right:M,out:N,
    assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_v,h)=>h.value})),
 deriveBinary({id:"far",left:any,right:H,out:F,assign:{owner:fromRight("owner")},selectedInputs:"right",realize:(_v,_x,h)=>h.value}),
 deriveBinary({id:"a+near",left:any,right:N,out:whole,assign:{},selectedInputs:"right",realize:(_v,_x,h)=>h.value}),
 deriveBinary({id:"a+far",left:any,right:F,out:whole,assign:{},selectedInputs:"right",realize:(_v,_x,h)=>h.value})];
 const cert=checkBoundedGrammar({lexicalPorts:[H,M,any],phraseRules:rs});
 expect(cert.rows.find(r=>r.id==="a+near")?.rightBucket).toBe("4"); // two possible extents × two original homographs
 expect(cert.rows.find(r=>r.id==="a+far")?.rightBucket).toBe("unbounded");
});

it("an opposite-end original is excluded only when that actual operation cannot meet the consumer condition",()=>{
 const vocab=lexicalVocabulary(["x","x"],s=>[s]),owner=original(),flag=oneOf(false,true);
 const h=boundedPort<{owner:object},string>("selector.h",{owner},{lexical:vocab});
 const any=boundedPort<{},string>("selector.unbound",{},{lexical:"span"});
 const s=boundedPort<{owner:object;external:boolean},string>("selector.either",{owner,external:flag});
 const good=boundedPort<{owner:object},string>("selector.qualified",{owner}),bad=boundedPort<{owner:object},string>("selector.foreign",{owner});
 const out=boundedPort<{},string>("selector.result",{});
 const binary=(n:string,p:typeof good)=>deriveBinary({id:n,left:any,right:p,out,assign:{},selectedInputs:"right",realize:(_f,_a,b)=>b.value});
 const rs=[deriveUnary({id:"near",input:h,out:s,assign:{owner:fromLeft("owner"),external:literal(false)},selectedInputs:"left",realize:(_f,x)=>x.value}),
     deriveBinary({id:"elsewhere",left:any,right:h,out:s,assign:{owner:fromRight("owner"),external:literal(true)},selectedInputs:"right",realize:(_f,_a,b)=>b.value}),
 ...([false,true] as const).map(external=>deriveUnary({id:"prefer."+external,input:s,out:external?bad:good,requires:[is(slot(s,"external"),external)],
   assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_f,x)=>x.value})),binary("admit",good),binary("reject",bad)];
 const c=checkBoundedGrammar({lexicalPorts:[h,any],phraseRules:rs});
 expect(c.rows.find(r=>r.id==="admit")?.rightBucket).toBe("2");
 expect(c.rows.find(r=>r.id==="reject")?.rightBucket).toBe("unbounded");
});

it("licenses one original finite preface without licensing a recursively shifting remote head",()=>{
 const V=lexicalVocabulary(["h","h"],x=>[x]),M=lexicalVocabulary(["first last"],x=>x.split(" ")),source=original(),f=oneOf(false,true);
 const h=boundedPort<{o:object;b:boolean},string>("shift.head",{o:source,b:f},{lexical:V}),prefix=boundedPort<{},string>("shift.front",{}, {lexical:M});
 const unit=boundedPort<{o:object;b:boolean},string>("shift.once",{o:source,b:f}),sp=boundedPort<{},string>("shift.unknown",{},{lexical:"span"});
 const result=boundedPort<{},string>("shift.result",{});
 const rs=[deriveUnary({id:"seed.shift",input:h,out:unit,assign:{o:fromLeft("o"),b:literal(false)},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveBinary({id:"one.prefix",left:prefix,right:unit,rightRequires:[is(slot(unit,"b"),false)],out:unit,
   assign:{o:fromRight("o"),b:literal(true)},selectedInputs:"right",realize:(_f,_p,o)=>o.value}),
 deriveBinary({id:"accept.shift",left:sp,right:unit,out:result,assign:{},selectedInputs:"right",realize:(_f,_p,o)=>o.value})];
 const base={lexicalPorts:[h,prefix,sp],phraseRules:rs};const good=checkBoundedGrammar(base);
 expect(good.supported).toBe(true);expect(Number(good.rows.find(x=>x.id==="accept.shift")!.rightBucket)).toBeLessThanOrEqual(18);
 const infinite=deriveBinary({id:"repeat.prefix",left:prefix,right:unit,out:unit,assign:{o:fromRight("o"),b:fromRight("b")},selectedInputs:"right",realize:(_f,_p,o)=>o.value});
 const bad=checkBoundedGrammar({...base,phraseRules:[...rs,infinite]});
 expect(bad.supported).toBe(false);expect(bad.rows.find(x=>x.id==="accept.shift")?.rightBucket).toBe("unbounded");
});

it("bounds a scoped producer by its own literals and exact copies, not another producer's full destination",()=>{
 const bit=oneOf(false,true),named=oneOf("none","A","B","C");
 const any=boundedPort<{},string>("scope.open",{}, {lexical:"span"});
 const h=boundedPort<{x:boolean;y:boolean},string>("scope.head",{x:bit,y:bit},{lexical:"unit"});
 const base={a:bit,b:bit,name:named};
 const alias=boundedPort<{a:boolean;b:boolean;name:string},string>("scope.alias",base);
 const independent=boundedPort<{a:boolean;b:boolean;name:string},string>("scope.independent",base);
 const out=boundedPort<{},string>("scope.out",{});
 const suffix=(p:typeof alias,b:ReturnType<typeof fromRight>)=>deriveBinary({
  id:p.id+".suffix",left:any,right:h,out:p,atEnd:true,
  assign:{a:fromRight("x"),b,name:literal("none")},selectedInputs:"right",realize:(_v,_left,r)=>r.value});
 const admit=(p:typeof alias)=>deriveBinary({id:"before."+p.id,left:any,right:p,out,
  assign:{},selectedInputs:"right",realize:(_v,_left,r)=>r.value});
 const rows=checkBoundedGrammar({lexicalPorts:[any,h],phraseRules:[
  suffix(alias,fromRight("x")),suffix(independent,fromRight("y")),admit(alias),admit(independent)]}).rows;
 expect(rows.find(row=>row.id==="before."+alias.id)?.rightBucket).toBe("2");
 expect(rows.find(row=>row.id==="before."+independent.id)?.rightBucket).toBe("4");
});

it("uses a producer's own one-of admission only on the field of its actual daughter",()=>{
 const V=lexicalVocabulary(["h","h"],x=>[x]),owner=original(),kind=oneOf("patient","measure","transform");
 const h=boundedPort<{kind:string;other:string;owner:object},string>("member.head",{kind,other:kind,owner},{lexical:V});
 const spread=boundedPort<{},string>("member.variable",{}, {lexical:"span"});
 const measured=boundedPort<{kind:string;owner:object},string>("member.measured",{kind,owner});
 const out=boundedPort<{},string>("member.out",{});
 const near=deriveUnary({id:"member.near",input:h,out:measured,assign:{kind:fromLeft("kind"),owner:fromLeft("owner")},selectedInputs:"left",realize:(_f,x)=>x.value});
 const far=(k:"kind"|"other",equate=false)=>deriveBinary({id:"member.far",left:spread,right:h,out:measured,rightRequires:[isOneOf(slot(h,k),"measure","transform"),...(equate?[same(slot(h,"kind"),slot(h,"other"))]:[])],
   assign:{kind:fromRight("kind"),owner:fromRight("owner")},selectedInputs:"right",realize:(_f,_a,b)=>b.value});
 const checks=["patient","measure","transform"].map(k=>deriveBinary({id:"member.need."+k,left:spread,right:measured,out,rightRequires:[is(slot(measured,"kind"),k)],assign:{},selectedInputs:"right",realize:(_v,_l,r)=>r.value}));
 const rows=(k:"kind"|"other",equate=false)=>checkBoundedGrammar({lexicalPorts:[h,spread],phraseRules:[near,far(k,equate),...checks]}).rows.filter(x=>x.id.startsWith("member.need.")).map(x=>x.rightBucket);
 const matching=rows("kind");expect(Number(matching[0])).toBeGreaterThan(0);expect(Number.isFinite(Number(matching[0]))).toBe(true);expect(matching.slice(1)).toEqual(["unbounded","unbounded"]);
 expect(rows("other")).toEqual(["unbounded","unbounded","unbounded"]);expect(rows("other",true)).toEqual(matching);
});
