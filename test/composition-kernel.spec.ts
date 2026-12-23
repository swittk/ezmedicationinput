import { describe, it, expect } from "vitest";
import { port, recordPort, field, is, same, present, agree, unary, binary, lexeme, compileGrammar } from "../src/composition/kernel";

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
