import { describe, it, expect } from "vitest";
import { port, recordPort, factoredPort, observe, field, is, same, present, agree, unary, binary, lexeme, compileGrammar } from "../src/composition/kernel";

describe("installed typed composition rules", () => {
  it("lets every complete registered deduction compete, independently of installation order", () => {
    const word=port<string>("w",v=>v),root=port<string>("root",v=>v);
    const low=binary({id:"a-low",left:word,right:word,out:root,weight:1,apply:()=>"wrong"});
    const high=binary({id:"z-high",left:word,right:word,out:root,weight:2,apply:()=>"right"});
    const original=[{},{}],tokens=original.map((source,i)=>lexeme(word,i,i+1,"word",source));
    for(const rules of [[low,high],[high,low]]){
      const chart=compileGrammar({lexicalPorts:[word],phraseRules:rules}).parse(2,tokens);
      expect(chart.at(root,0,2).map(f=>f.value)).toEqual(["right","wrong"]);
      const proof=chart.best(root)!.proof;
      expect(proof.kind).toBe("binary");
      if(proof.kind==="binary"){
        expect(proof.left.proof).toEqual({kind:"lexical",source:original[0]});
        expect(proof.right.proof).toEqual({kind:"lexical",source:original[1]});
      }
      expect(chart.best(word)).toBeUndefined();
    }
  });
  it("keeps opposite original owners apart and indexes source identity before joining", () => {
    const host=port<{o:object}>("host",v=>[v.o]), tail=port<{o:object}>("tail",v=>[v.o]);
    const root=port<{o:object}>("root",v=>[v.o]); const owners=Array.from({length:16},()=>({span:"same"}));
    let calls=0;const rule=binary({id:"same-owner",left:host,right:tail,out:root,
      index:{left:l=>l.value.o,right:r=>r.value.o},apply:(l,r)=>{calls++;expect(l.value.o).toBe(r.value.o);return l.value;}});
    const targets=owners.flatMap(o=>[lexeme(host,0,1,{o},o),lexeme(tail,1,2,{o},o)]);
    const c=compileGrammar({lexicalPorts:[host,tail],phraseRules:[rule]}).parse(2,targets);
    expect(c.at(root,0,2)).toHaveLength(16);expect(calls).toBe(16);
    expect(c.metrics.binaryAttempts).toBe(16);expect(c.metrics.indexedLookups).toBe(16);
  });
  it("packs equivalent values before exposing the winning, higher-ranked source to further rules", () => {
    const a=port<number>("a",String),b=port<number>("b",String),c=port<number>("c",String);
    const late=unary({id:"r2",input:a,out:b,weight:2,apply:v=>v.value});
    const earlier=unary({id:"r1",input:a,out:b,weight:1,apply:v=>v.value});
    const finish=unary({id:"done",input:b,out:c,apply:v=>v.value});
    const chart=compileGrammar({lexicalPorts:[a],phraseRules:[finish,earlier,late]}).parse(1,[lexeme(a,0,1,2,{})]);
    const best=chart.best(c)!;expect(best.score).toBe(2);expect(chart.metrics.packed).toBe(1);
    expect(best.proof.kind==="unary"&&best.proof.input.proof).toMatchObject({kind:"unary",rule:"r2"});
    expect(()=>compileGrammar({lexicalPorts:[a],phraseRules:[late,unary({id:"bad",input:b,out:a,apply:v=>v.value})]})).toThrow(/Cyclic/);
  });
  it("offers exactly the legal anchored clause-sequence and competing local attachment at N2/4/8/16", () => {
    const clause=port<number>("clause",String),program=port<number>("program",String);
    const initial=unary({id:"begin",input:clause,out:program,atStart:true,apply:i=>i.value});
    const next=binary({id:"append",left:program,right:clause,out:program,atStart:true,apply:(l,r)=>l.value+r.value});
    const alt=binary({id:"alternate",left:program,right:clause,out:program,atStart:true,weight:-1,apply:(l,r)=>l.value+r.value});
    for(const n of [2,4,8,16]){
      const c=compileGrammar({lexicalPorts:[clause],phraseRules:[next,initial,alt]}).parse(n,Array.from({length:n},(_,i)=>lexeme(clause,i,i+1,1,{})));
      expect(c.best(program)?.value).toBe(n);
      expect([c.metrics.binaryAttempts,c.metrics.packed,c.metrics.states]).toEqual([2*(n-1),n-1,2*n]);
      expect(c.best(program)?.score).toBe(0);
    }
  });
});

it("uses registered feature equations for admission and postings rather than rechecking them in apply", () => {
  type D = {head:object; directive:object; negative:boolean};
  const signed=recordPort<D>("signed",{head:true,directive:true,negative:true});
  const host=recordPort<{head:object}>("host",{head:true}), out=port<string>("accepted",String);
  const sx=field(signed,"head",s=>s.head), dx=field(signed,"directive",s=>s.directive),
    neg=field(signed,"negative",s=>s.negative), hx=field(host,"head",s=>s.head);
  let invocations=0;const rule=binary({id:"signed-owner",left:signed,right:host,out,
    leftRequires:[is(neg,true),same(sx,dx),present(dx)],unify:[agree(dx,hx)],
    apply(){invocations++;return "accepted";}});
  const owner={}, other={};
  const rows=[lexeme(signed,0,1,{head:owner,directive:owner,negative:true},{}),
    lexeme(signed,0,1,{head:owner,directive:other,negative:true},{}),
    lexeme(signed,0,1,{head:owner,directive:owner,negative:false},{}),
    lexeme(host,1,2,{head:other},{}),lexeme(host,1,2,{head:owner},{})];
  const c=compileGrammar({lexicalPorts:[signed,host],phraseRules:[rule]}).parse(2,rows);
  expect([c.metrics.binaryAttempts,invocations,c.best(out)?.value]).toEqual([1,1,"accepted"]);
});

it("cannot lose a later legal continuation when a derived opaque carrier proposed a lossy key", () => {
  const seed=port<{owner:object}>("seed",v=>[v.owner]),opaque=port<{owner:object}>("opaque",()=>"same");
  const tail=port<object>("tail",()=>""),out=port<string>("out",String),wanted={},other={};
  const parents=unary({id:"owner",input:seed,out:opaque,apply:s=>({owner:s.value.owner})});
  const attach=binary({id:"late",left:opaque,right:tail,out,apply:(l,r)=>l.value.owner===r.value?"attached":undefined});
  const result=compileGrammar({lexicalPorts:[seed,tail],phraseRules:[parents,attach]}).parse(2,[
    lexeme(seed,0,1,{owner:other},{},8),lexeme(seed,0,1,{owner:wanted},{}),lexeme(tail,1,2,wanted,{})]);
  expect(result.at(opaque,0,1)).toHaveLength(2); expect(result.best(out)?.value).toBe("attached");
});

it("interns complete declared records, never undeclared fields or original nested owners", () => {
  const leaf=port<number>("n",String),rec=recordPort<{n:number;origin:object}>("r",{origin:true,n:true}),owner={};
  const a=unary({id:"a",input:leaf,out:rec,apply:x=>({n:x.value,origin:owner})}),
    b=unary({id:"b",input:leaf,out:rec,apply:x=>({n:x.value,origin:owner})});
  const result=compileGrammar({lexicalPorts:[leaf],phraseRules:[a,b]}).parse(1,[lexeme(leaf,0,1,1,{})]);
  expect(result.at(rec,0,1)).toHaveLength(1);expect(result.best(rec)?.value.origin).toBe(owner);
  const invalid=unary({id:"bad",input:leaf,out:rec,apply:x=>({n:x.value,origin:owner,hidden:"ownership"})});
  expect(()=>compileGrammar({lexicalPorts:[leaf],phraseRules:[invalid]}).parse(1,[lexeme(leaf,0,1,1,{})])).toThrow(/Undeclared record slot/);
});

it("keeps independent alternatives as a packed product, realizes only the global optimum and retains original marginals", () => {
  type Facet = { readonly lastOwner:object };
  type Atom = {readonly owner:object;readonly label:string};
  const word=port<Atom>("word",v=>[v.owner,v.label]),program=factoredPort<Facet,string>("program",{lastOwner:true});
  let realizations=0;
  const begin=unary({id:"begin",input:word,out:program,atStart:true,apply:a=>({lastOwner:a.value.owner}),
    realize:(_f,a)=>{realizations++;return a.value.label;}});
  const append=binary({id:"append",left:program,right:word,out:program,atStart:true,
    apply:(prior,a)=>{
      expect(Object.keys(prior.value)).toEqual(["lastOwner"]);
      expect("proof" in prior || "supports" in prior || "score" in prior).toBe(false);
      return {lastOwner:a.value.owner};
    },realize:(_f,l,r)=>{realizations++;return l.value+r.value.label;}});
  for(const n of [1,2,4,8,16,32]){
    const lexical=[], originals=new Set<object>();
    for(let i=0;i<n;i++){const owner={i};for(const [label,rank] of [["A",0],["B",1]] as const){
      const src={i,label};originals.add(src);lexical.push(lexeme(word,i,i+1,{owner,label},src,rank));}}
    const chart=compileGrammar({lexicalPorts:[word],phraseRules:[append,begin]}).parse(n,lexical);
    const best=chart.best(program)!;expect(best.score).toBe(n);expect(realizations).toBe(0);
    const counts=new Map<object,bigint>(),receipts=new Set<object>();
    const count=(f:typeof best|any):bigint=>{
      if(counts.has(f))return counts.get(f)!;
      let total=0n;for(const arm of f.supports){const q=arm.proof;if(q.kind==="lexical"){receipts.add(q.source);total++;}
        else if(q.kind==="unary")total+=count(q.input);else total+=count(q.left)*count(q.right);}
      counts.set(f,total);return total;};
    expect(count(best)).toBe(2n**BigInt(n));expect(receipts).toEqual(originals);
    expect(chart.metrics.binaryAttempts).toBe(2*(n-1));expect(chart.metrics.states).toBe(3*n);
    expect(realizations).toBe(0);expect(best.value).toBe("B".repeat(n));expect(best.value).toBe("B".repeat(n));
    expect(realizations).toBe(n);realizations=0;
  }
});
it("retains a nonwinning prefix needed by a later exact-owner relation and refuses a deferred result as a lexical offer", () => {
  const prefix=port<{owner:object;label:string}>("p",v=>[v.owner]);
  const state=factoredPort<object,string>("past",v=>[v]), suffix=port<object>("dependent",v=>[v]);
  const out=port<string>("joined",String),x={},y={};
  const enter=unary({id:"enter",input:prefix,out:state,apply:p=>p.value.owner,realize:(_f,p)=>p.value.label});
  const l=field(state,"last-owner",x=>x),r=field(suffix,"requires-owner",x=>x);
  const link=binary({id:"bind-original",left:state,right:suffix,out,unify:[agree(l,r)],apply:()=> "bound"});
  const chart=compileGrammar({lexicalPorts:[prefix,suffix],phraseRules:[enter,link]}).parse(2,[
    lexeme(prefix,0,1,{owner:x,label:"wrong"},{},30),lexeme(prefix,0,1,{owner:y,label:"right"},{}),lexeme(suffix,1,2,y,{})]);
  expect(chart.at(state,0,1).map(c=>c.value)).toEqual(["wrong","right"]);
  expect(chart.metrics.binaryAttempts).toBe(1);
  const proof=chart.best(out)!.proof;expect(proof.kind==="binary"&&proof.left.value).toBe("right");
  expect(()=>compileGrammar({lexicalPorts:[state],phraseRules:[]})).toThrow(/cannot be a lexical/);
  expect(()=>compileGrammar({lexicalPorts:[prefix],phraseRules:[unary({id:"bad",input:prefix,out:state,apply:x=>x.value.owner})]})).toThrow(/requires its own realization/);
});

it("observes only an original registered enclosure and never joins a term halfway across its source scope",()=>{
 const token=port<number>("t",String),pair=port<object>("pair",o=>[o]),opened=port<object>("o",o=>[o]),group=port<object>("g",o=>[o]),word=port<number>("m",String);
 const open=observe({id:"start",input:token,evidence:pair,at:"start",out:opened,apply:(_t,e)=>e.value});
 const fill=binary({id:"fill",left:opened,right:token,out:opened,scopes:[pair],apply:(o)=>o.value});
 const join=binary({id:"test",left:token,right:token,out:word,scopes:[pair],apply:(a,b)=>a.value+b.value});
 const close=observe({id:"close",input:opened,evidence:pair,at:"exact",out:group,apply:(o,e)=>o.value===e.value?e.value:undefined});
 const actual={},wrong={},lex=Array.from({length:4},(_,i)=>lexeme(token,i,i+1,i,{}));
 const g=compileGrammar({lexicalPorts:[token,pair],phraseRules:[open,fill,join,close]});
 const chart=g.parse(4,[...lex,lexeme(pair,1,3,actual,actual),lexeme(pair,1,2,wrong,wrong)]);
 expect(chart.at(word,0,2)).toHaveLength(0);expect(chart.at(word,2,4)).toHaveLength(0);expect(chart.at(word,1,3)).toHaveLength(1);
 const selected=chart.at(group,1,3);expect(selected).toHaveLength(1);expect(selected[0].value).toBe(actual);
 expect(chart.at(group,1,4)).toHaveLength(0);expect(compileGrammar({lexicalPorts:[token,pair],phraseRules:[open,fill,close]}).parse(4,lex).at(group,1,3)).toHaveLength(0);
 expect(()=>compileGrammar({lexicalPorts:[token],phraseRules:[open]})).toThrow(/not registered lexical/);
});

it("never ranks original ownership by source interning or provider arrival order",()=>{
 const all=port<{tag:string}>("in",()=>"same"),out=recordPort<{tag:string}>("out",{tag:true});
 const same=unary({id:"shared",input:all,out,apply:i=>({tag:i.value.tag})});
 const grammar=compileGrammar({lexicalPorts:[all],phraseRules:[same]});
 const x=lexeme(all,0,1,{tag:"A"},{}),y=lexeme(all,0,1,{tag:"B"},{});
 for(const facts of [[x,y],[y,x]]){
   const c=grammar.parse(1,facts);expect(c.best(out)?.value.tag).toBe("A");
   expect(c.at(out,0,1).map(f=>f.value.tag)).toEqual(["A","B"]);expect(c.at(all,0,1)).toHaveLength(2);}
 const owner=port<{tag:string}>("private",()=>"same",v=>v.tag==="B"?"0":"1");
 const hidden=factoredPort<true,string>("obligation",String);
 const read=unary({id:"read",input:owner,out:hidden,apply:()=>true as const,realize:(_f,o)=>o.value.tag});
 for(const tags of [["A","B"],["B","A"]]){
   const c=compileGrammar({lexicalPorts:[owner],phraseRules:[read]}).parse(1,tags.map(tag=>lexeme(owner,0,1,{tag},{})));
   expect(c.best(hidden)?.value).toBe("B");expect(c.best(hidden)?.supports).toHaveLength(2);}
});

it("treats empty and absent preferences alike before inspecting stable semantic distinctions",()=>{
 const source=port<{tag:string}>("in",v=>v.tag,v=>v.tag==="A"?undefined:"");
 const shared=factoredPort<true,string>("out",String);
 const same=unary({id:"common",input:source,out:shared,apply:()=>true as const,realize:(_f,s)=>s.value.tag});
 for(const tags of [["A","B"],["B","A"]]){
   const c=compileGrammar({lexicalPorts:[source],phraseRules:[same]}).parse(1,tags.map(tag=>lexeme(source,0,1,{tag},{})));
   expect(c.at(source,0,1).map(x=>x.value.tag)).toEqual(["A","B"]);expect(c.best(shared)?.value).toBe("A");}
});

it("derives a nested family's demand from an unrelated consumer's actual posting, not a list of callers",()=>{
 const atom=port<number>("atom",String),link=port<string>("link",String),next=port<string>("phase",String),mark=port<number>("marked",String),
   more=port<number>("group",String),local=port<number>("complete",String),prefix=port<number>("prefix",String),result=port<number>("result",String);
 const family=[unary({id:"base",input:atom,out:more,apply:a=>a.value}),binary({id:"coord",left:more,right:link,out:mark,apply:g=>g.value}),
   binary({id:"append",left:mark,right:atom,out:more,apply:(g,a)=>g.value+a.value}),unary({id:"seal",input:more,out:local,apply:g=>g.value})];
 const alone=unary({id:"top",input:local,out:result,apply:l=>l.value});
 const boundary=binary({id:"third-party.pending",left:result,right:next,out:prefix,apply:r=>r.value});
 const complete=binary({id:"third-party.receive",left:prefix,right:local,out:result,apply:(p,g)=>1000*p.value+g.value});
 const g=compileGrammar({lexicalPorts:[atom,link,next],phraseRules:[...family,alone,boundary,complete]});
 for(const n of [1,2,4,8,16]){
   const rows:ReturnType<typeof lexeme<any>>[]=[lexeme(atom,0,1,2,{}),lexeme(next,1,2,"next",{})];
   for(let i=0;i<n;i++){if(i)rows.push(lexeme(link,2*i+1,2*i+2,"+",{}));rows.push(lexeme(atom,2*i+2,2*i+3,1,{}));}
   const length=2*n+1,broad=g.parse(length,rows),query=g.parse(length,rows,[result]),q=query.best(result)!;
   expect(q.value).toBe(2000+n);expect(q.score).toBe(broad.best(result)?.score);const walk=(root:any)=>{const order:string[]=[];const todo=[root];while(todo.length){const x=todo.pop()!.proof;
     if(x.kind==="lexical"){order.push("source");continue;}order.push(x.rule);
     if(x.kind==="binary")todo.push(x.right,x.left);else todo.push(x.input);}return order;};
   expect(walk(q)).toEqual(walk(broad.best(result)));
   expect(query.metrics.binaryAttempts).toBeLessThanOrEqual(3*n+1);
   if(n>=8)expect(broad.metrics.binaryAttempts).toBeGreaterThan(2*query.metrics.binaryAttempts);
 }
});
it("only forbids joins strictly inside the declared lexical source",()=>{
 const unit=port<string>("unit",x=>x),span=port<string>("whole-source",x=>x),pair=port<string>("combined",x=>x);
 const join=binary({id:"combine",left:unit,right:unit,out:pair,indivisibleAtSplit:[span],apply:(l,r)=>l.value+r.value});
 expect(()=>compileGrammar({lexicalPorts:[unit],phraseRules:[join]})).toThrow(/not registered lexical evidence/);
 const atoms=Array.from({length:4},(_,i)=>lexeme(unit,i,i+1,String(i),{}));
 const c=compileGrammar({lexicalPorts:[unit,span],phraseRules:[join]}).parse(4,[...atoms,lexeme(span,1,3,"range",{})]);
 expect(c.at(pair,0,2).map(s=>s.value)).toEqual(["01"]);
 expect(c.at(pair,1,3)).toHaveLength(0);
 expect(c.at(pair,2,4).map(s=>s.value)).toEqual(["23"]);
});

it("closes a bare argument only in the absence of its original immediate lexical continuation",()=>{
 const n=port<number>("n",n=>[n]), unit=port<string>("original-unit",u=>u), out=port<number>("point",n=>[n]);
 const rule=binary({id:"two",left:n,right:n,out,unlessFollowedBy:[unit],apply:(l,r)=>l.value*r.value});
 expect(()=>compileGrammar({lexicalPorts:[n],phraseRules:[rule]})).toThrow(/registered lexical/);
 const g=compileGrammar({lexicalPorts:[n,unit],phraseRules:[rule]});
 const a=lexeme(n,0,1,2,{}),b=lexeme(n,1,2,3,{});
 expect(g.parse(3,[a,b,lexeme(unit,2,3,"cm",{})]).at(out,0,2)).toHaveLength(0);
 expect(g.parse(4,[a,b,lexeme(unit,3,4,"cm",{})]).at(out,0,2).map(x=>x.value)).toEqual([6]);
});
