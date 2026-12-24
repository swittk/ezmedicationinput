import {expect,it} from "vitest";
import {boundedPort,deriveBinary,deriveUnary,checkBoundedGrammar,literal,fromLeft,slot,oneOf} from "../../src/composition/bounded";
import {is,type RegisteredRule} from "../../src/composition/kernel";
type Slots=Record<string,boolean>;
const flag=oneOf(false,true);
/** One head that takes each of its complements at most once, in any order. */
function valence(size:number,extent:"unit"|"span"){
 const names=Array.from({length:size},(_,i)=>"slot"+i),layout:Record<string,typeof flag>={};for(const k of names)layout[k]=flag;
 const head=boundedPort<{},string>("head",{},{lexical:extent}),word=boundedPort<{},string>("word",{},{lexical:"unit"});
 const phrase=boundedPort<Slots,string>("phrase",layout as never),done=boundedPort<{},string>("done",{});
 const copy=(changed:Slots)=>{const plan:Record<string,ReturnType<typeof literal>>={};
   for(const k of names)plan[k]=k in changed?literal(changed[k]):fromLeft(k);return plan as never;};
 const none:Slots={};for(const k of names)none[k]=false;
 const step=(id:string,needs:Slots,gives:Slots)=>deriveBinary({id,left:phrase,right:word,out:phrase,
   leftRequires:Object.keys(needs).map(k=>is(slot(phrase,k),needs[k])),assign:copy(gives),selectedInputs:"left",realize:(_f,l)=>l.value});
 const accept=(id:string,needs:Slots)=>deriveBinary({id,left:word,right:phrase,out:done,
   rightRequires:Object.keys(needs).map(k=>is(slot(phrase,k),needs[k])),assign:{},selectedInputs:"left",realize:(_f,l)=>l.value});
 const seed=deriveUnary({id:"seed",input:head,out:phrase,assign:copy(none),selectedInputs:"left",realize:(_f,h)=>h.value});
 const fill=(k:string)=>step("fill."+k,{[k]:false},{[k]:true});
 return {names,step,accept,seed,fill,check:(...rules:RegisteredRule[])=>checkBoundedGrammar({lexicalPorts:[head,word],phraseRules:rules})};
}
it("proves finite height for many independent slots without visiting every subset of them",()=>{
 const g=valence(40,"span"),c=g.check(g.seed,...g.names.map(g.fill));
 expect(c.unboundedExtents).toEqual([]);expect(c.supported).toBe(true);
 expect(c.global.find(x=>x.port==="phrase")?.via).toMatch(/finite-height/);
});
it("does not accept a slot that can be emptied and filled again",()=>{
 const g=valence(6,"span"),c=g.check(g.seed,...g.names.map(g.fill),g.step("reopen",{slot2:true},{slot2:false}));
 expect(c.supported).toBe(false);expect(c.unboundedExtents).toContain("phrase");
});
it("accepts reopening when each reopening spends another slot for good",()=>{
 const g=valence(6,"span"),c=g.check(g.seed,...g.names.map(g.fill),g.step("reopen",{slot2:true,slot3:false},{slot2:false,slot3:true}));
 expect(c.unboundedExtents).toEqual([]);expect(c.supported).toBe(true);
});
it("excludes only states that no order of rules can reach",()=>{
 const g=valence(6,"unit"),others=g.names.slice(2).map(g.fill),dependent=g.step("fill.slot1",{slot0:true,slot1:false},{slot1:true});
 const probe=[g.accept("alone",{slot0:false,slot1:true}),g.accept("alone.also",{slot0:false,slot1:true,slot4:true}),g.accept("both",{slot0:true,slot1:true})];
 const bucket=(c:ReturnType<typeof g.check>,id:string)=>c.rows.find(r=>r.id===id)!.rightBucket;
 const strict=g.check(g.seed,g.fill("slot0"),dependent,...others,...probe);
 expect(bucket(strict,"alone")).toBe("0");expect(bucket(strict,"alone.also")).toBe("0");expect(Number(bucket(strict,"both"))).toBeGreaterThan(0);
 const released=g.check(g.seed,g.fill("slot0"),dependent,g.step("release",{slot0:true,slot1:true,slot5:false},{slot0:false,slot5:true}),...others,...probe);
 expect(Number(bucket(released,"alone"))).toBeGreaterThan(0);expect(Number(bucket(released,"alone.also"))).toBeGreaterThan(0);
});

it("follows reversible renamings through another port, including a single reset reached only through a second slot",()=>{
 const ext=boundedPort<{},string>("extension",{},{lexical:"span"}),word=boundedPort<{},string>("word",{},{lexical:"unit"});
 const a=boundedPort<{latched:boolean,used:boolean},string>("a",{latched:flag,used:flag}),b=boundedPort<{marked:boolean,spent:boolean},string>("b",{marked:flag,spent:flag});
 const seed=deriveUnary({id:"seed",input:ext,out:a,assign:{latched:literal(false),used:literal(false)},selectedInputs:"left",realize:(_f,l)=>l.value});
 const close=deriveBinary({id:"close",left:a,right:word,out:b,leftRequires:[is(slot(a,"latched"),false)],
   assign:{marked:literal(true),spent:fromLeft("used")},selectedInputs:"left",realize:(_f,l)=>l.value});
 const paid=deriveBinary({id:"paid",left:b,right:word,out:a,leftRequires:[is(slot(b,"marked"),true),is(slot(b,"spent"),false)],
   assign:{latched:literal(false),used:literal(true)},selectedInputs:"left",realize:(_f,l)=>l.value});
 const reset=deriveBinary({id:"refill",left:b,right:word,out:a,leftRequires:[is(slot(b,"spent"),true)],
   assign:{latched:literal(false),used:literal(false)},selectedInputs:"left",realize:(_f,l)=>l.value});
 for(const flip of [false,true]){const check=(...rs:RegisteredRule[])=>checkBoundedGrammar({lexicalPorts:[ext,word],phraseRules:flip?rs.reverse():rs});
  expect(check(seed,close,paid).supported).toBe(true);
  const revived=check(seed,close,paid,reset);expect(revived.supported).toBe(false);expect(revived.unboundedExtents).toEqual(expect.arrayContaining(["a","b"]));}
});

it("does not certify a repeatable extent in an independently enumerated two-port, two-slot automaton",()=>{
 const word=boundedPort<{},string>("word",{},{lexical:"unit"}),ext=boundedPort<{},string>("seed-source",{},{lexical:"span"});
 const ps=[0,1].map(i=>boundedPort<{a:boolean,b:boolean},string>("control"+i,{a:flag,b:flag}));
 const seed=deriveUnary({id:"seed",input:ext,out:ps[0],assign:{a:literal(false),b:literal(false)},selectedInputs:"left",realize:(_f,l)=>l.value});
 // Concrete transitions visit (port, both slot values), rather than relying on the verifier's
 // individual per-field value graphs. Bit 2 switches the port at every actual consuming step.
 const edges=[[0,5],[5,2],[2,7],[7,0],[0,6],[6,3],[3,5]];
 const rs=edges.map(([a,b],i)=>deriveBinary({id:"step"+i,left:ps[a>>2],right:word,out:ps[b>>2],
  leftRequires:[is(slot(ps[a>>2],"a"),!!(a&1)),is(slot(ps[a>>2],"b"),!!(a&2))],
  assign:{a:literal(!!(b&1)),b:literal(!!(b&2))},selectedInputs:"left",realize:(_f,l)=>l.value}));
 let cyclic=0,admitted=0;
 for(let set=0;set<1<<edges.length;set++){const enabled=edges.map((_,i)=>!!(set&(1<<i))),path=new Set<number>();
  const cycle=(node:number):boolean=>{if(path.has(node))return true;path.add(node);
   const found=edges.some(([a,b],i)=>enabled[i]&&a===node&&cycle(b));path.delete(node);return found;};
  const repeats=cycle(0),c=checkBoundedGrammar({lexicalPorts:[ext,word],phraseRules:[seed,...rs.filter((_,i)=>enabled[i])]});
  if(repeats){cyclic++;expect(c.supported,"enabled "+set).toBe(false);}if(c.supported)admitted++;
 }
 expect(cyclic).toBeGreaterThan(0);expect(admitted).toBeGreaterThan(0);
});
