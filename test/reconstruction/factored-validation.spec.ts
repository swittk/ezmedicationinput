import { expect,it } from "vitest";
import { binary,compileGrammar,factoredPort,lexeme,port,unary, type Constituent } from "../../src/composition/kernel";

it("retains exponentially many hidden histories without running realization during admission",()=>{
  const seed=port<{name:string}>("factored.seed",v=>v.name);
  const item=factoredPort<{step:string},string>("factored.item",{step:true});
  const path=factoredPort<{list:true},string[]>("factored.path",{list:true});
  let reads=0;
  const project=unary({id:"factor.project",input:seed,out:item,apply:()=>({step:"ok"}),
    realize:(_,v)=>{reads++;return v.value.name;}});
  const anchor=unary({id:"factor.anchor",input:item,out:path,atStart:true,
    apply:v=>{expect(Reflect.ownKeys(v.value)).toEqual(["step"]);return {list:true as const};},
    realize:(_,v)=>[v.value]});
  const append=binary({id:"factor.append",left:path,right:item,out:path,atStart:true,
    apply:(a,b)=>{expect(Reflect.ownKeys(a.value)).toEqual(["list"]);expect(Reflect.ownKeys(b.value)).toEqual(["step"]);return {list:true as const};},
    realize:(_,a,b)=>[...a.value,b.value]});
  const g=compileGrammar({lexicalPorts:[seed],phraseRules:[project,anchor,append]});
  for(const n of [2,4,8,16]){
    reads=0;
    const entries=[];
    for(let i=0;i<n;i++)for(const k of [0,1]){
      const source={name:["low","high"][k]+i};
      entries.push(lexeme(seed,i,i+1,source,source,k));
    }
    const c=g.parse(n,entries),root=c.best(path)!;
    expect(reads).toBe(0);
    expect(c.metrics.binaryAttempts).toBe(n-1);
    const memo=new Map<Constituent<unknown>,number>();
    const count=(f:Constituent<unknown>):number=>{
      if(memo.has(f))return memo.get(f)!;let ways=0;
      for(const arm of f.supports){const h=arm.proof;
        ways+=h.kind==="lexical"?1:h.kind==="unary"?count(h.input):count(h.left)*count(h.right);}
      memo.set(f,ways);return ways;
    };
    expect(count(root)).toBe(2**n);expect(memo.size).toBeLessThanOrEqual(4*n);
    expect(root.score).toBe(n);expect(root.value).toEqual(Array.from({length:n},(_,i)=>"high"+i));
    expect(reads).toBe(n);
  }
});

it("retains the lower-scoring compatible original when a later position is licensed by owner identity",()=>{
  const raw=port<{owner:object; payload:string}>("marginal.raw",v=>[v.owner,v.payload]);
  const open=factoredPort<{owner:object},string>("marginal.open",{owner:true});
  const target=port<object>("marginal.target",v=>[v]);
  const accepted=factoredPort<{ok:true},string>("marginal.bound",{ok:true});
  const a={},b={};const issue=unary({id:"marginal.issue",input:raw,out:open,apply:x=>({owner:x.value.owner}),realize:(_,v)=>v.value.payload});
  const pair=binary({id:"marginal.bind",left:open,right:target,out:accepted,index:{left:x=>x.value.owner,right:x=>x.value},
    apply:(l,r)=>l.value.owner===r.value?{ok:true as const}:undefined,realize:(_,l)=>l.value});
  const r=compileGrammar({lexicalPorts:[raw,target],phraseRules:[issue,pair]}).parse(2,[
    lexeme(raw,0,1,{owner:a,payload:"incompatible high"},a,20),lexeme(raw,0,1,{owner:b,payload:"compatible low"},b,2),
    lexeme(target,1,2,b,b)]);
  expect(r.at(open,0,1)).toHaveLength(2);expect(r.best(accepted)?.value).toBe("compatible low");
  expect(r.best(accepted)?.score).toBe(2);
});
