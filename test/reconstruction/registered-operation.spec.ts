import { describe, expect, it } from "vitest";
import { binary, compileGrammar, lexeme, port, unary } from "../../src/composition/kernel";

// Deliberately not a medication grammar family. It can only use the public registration API.
const bead = port<{ edge: string; colour: string }>("fixture.bead", v => JSON.stringify([v.edge, v.colour]));
const slot = port<{ edge: string; label: string }>("fixture.slot", v => JSON.stringify([v.edge, v.label]));
const receipt = port<{ edge: string; hue: string; reading: string }>("fixture.receipt", v => JSON.stringify([v.edge, v.hue, v.reading]));
const seal = port<string>("fixture.seal", v => v);
const sameTextA = {surface:"blue"}, sameTextB = {surface:"blue"}, socketA = {surface:"slot"};
const stock = [
  lexeme(bead,0,1,{edge:"a",colour:"blue"},sameTextA),
  lexeme(bead,0,1,{edge:"b",colour:"blue"},sameTextB),
  lexeme(slot,1,2,{edge:"a",label:"cup"},socketA)
];
function shape(id: string, reading: string, weight: number, index = true){
  return binary({id,left:bead,right:slot,out:receipt,weight,
    index:index?{left:l=>l.value.edge,right:r=>r.value.edge}:undefined,
    apply(l,r){return l.value.edge===r.value.edge?
      {edge:l.value.edge,hue:l.value.colour,reading}:undefined;}});
}
const toSeal = unary({id:"fixture.publish",input:receipt,out:seal,
  apply(item){return [item.value.edge,item.value.hue,item.value.reading].join("/");}});
const exact = shape("fixture.adjacent","warm",7);
const competing = shape("fixture.rival","cold",2);

describe("independent grammar module installation and actual original proofs",()=>{
  it("does not produce the new family's conclusion unless its rule is installed",()=>{
    const without=compileGrammar({lexicalPorts:[bead,slot],phraseRules:[toSeal]}).parse(2,stock);
    expect(without.at(seal,0,2)).toHaveLength(0);
    const withFamily=compileGrammar({lexicalPorts:[bead,slot],phraseRules:[exact,toSeal]}).parse(2,stock);
    expect(withFamily.best(seal)?.value).toBe("a/blue/warm");
  });
  it("ranks complete rivals independent of declaration/seed order and does not stop after first success",()=>{
    for(const rs of [[exact,competing,toSeal],[toSeal,competing,exact]])
      for(const entries of [stock,stock.slice().reverse()]){
        const result=compileGrammar({lexicalPorts:[bead,slot],phraseRules:rs}).parse(2,entries);
        expect(result.best(seal)?.value).toBe("a/blue/warm");
        expect(result.at(seal,0,2).map(v=>v.value).sort()).toEqual(["a/blue/cold","a/blue/warm"]);
      }
  });
  it("recovers the identical candidate set with or without its optional typed pairing index",()=>{
    for(const index of [true,false]){
      const g=compileGrammar({lexicalPorts:[bead,slot],phraseRules:[shape("fixture.pair","warm",7,index),toSeal]});
      const r=g.parse(2,[...stock,lexeme(slot,1,2,{edge:"b",label:"cup"},{surface:"slot"})]);
      expect(r.at(seal,0,2).map(v=>v.value).sort()).toEqual(["a/blue/warm","b/blue/warm"]);
    }
  });
  it("preserves equal-score distinct complete meanings, original source identity and actual rule daughters",()=>{
    const tie=shape("fixture.rival","cold",7);
    const r=compileGrammar({lexicalPorts:[bead,slot],phraseRules:[exact,tie,toSeal]}).parse(2,stock);
    const roots=r.at(seal,0,2);
    expect(roots.map(v=>v.value).sort()).toEqual(["a/blue/cold","a/blue/warm"]);
    for(const root of roots){
      expect([root.start,root.end]).toEqual([0,2]);
      const proof=root.proof;
      expect(proof.kind).toBe("unary");
      if(proof.kind!=="unary")throw Error("missing original unary receipt");
      const joined=proof.input.proof;
      expect(joined.kind).toBe("binary");
      if(joined.kind!=="binary")throw Error("missing original binary receipt");
      expect([joined.left.start,joined.left.end,joined.right.start,joined.right.end]).toEqual([0,1,1,2]);
      expect(joined.left.proof.kind==="lexical" && joined.left.proof.source).toBe(sameTextA);
      expect(joined.right.proof.kind==="lexical" && joined.right.proof.source).toBe(socketA);
      expect(joined.left.port).toBe(bead);expect(joined.right.port).toBe(slot);
    }
  });
  it("cannot substitute equal surface text, unregistered role or a nonadjacent occurrence",()=>{
    const otherRole=port<{edge:string;label:string}>("fixture.other-role",s=>s.edge);
    const g=compileGrammar({lexicalPorts:[bead,slot,otherRole],phraseRules:[exact,toSeal]});
    const wrongRole=lexeme(otherRole,1,2,{edge:"a",label:"cup"},socketA);
    for(const [width,seeds] of [
      [2,[stock[1],stock[2]]], [2,[stock[0],wrongRole]],
      [3,[stock[0],lexeme(slot,2,3,{edge:"a",label:"cup"},socketA)]],
      [3,[stock[0],stock[2]]]
    ] as const)expect(g.parse(width,seeds).best(seal)).toBeUndefined();
  });
  it("closes each licensed directed edge once; wrong-key Cartesian pairs never enter the operation",()=>{
    for(const width of [2,4,8,16,32]){
      let calls=0;
      const matching=binary({id:"fixture.indexed",left:bead,right:slot,out:receipt,
        index:{left:l=>l.value.edge,right:r=>r.value.edge},apply(l,r){
          calls++;if(l.value.edge!==r.value.edge)throw Error("nonmatching occurrence reached operation");
          return {edge:l.value.edge,hue:l.value.colour,reading:r.value.label};}});
      const entries=[];
      for(let n=0;n<width;n++){const edge=String(n);
        entries.push(lexeme(bead,0,1,{edge,colour:"blue"},{n,part:0}),lexeme(slot,1,2,{edge,label:"cup"},{n,part:1}));}
      const roots=compileGrammar({lexicalPorts:[bead,slot],phraseRules:[matching,toSeal]}).parse(2,entries).at(seal,0,2);
      expect(roots).toHaveLength(width);expect(calls).toBe(width);
    }
  });
  it("does not collapse two original ownership occurrences with identical spelling, offsets and roles",()=>{
    const a={text:"blue",start:0,end:4},b={...a};
    const source=port<{owner:object}>("fixture.identity.source",v=>[v.owner]);
    const selector=port<{owner:object}>("fixture.identity.selector",v=>[v.owner]);
    const published=port<object>("fixture.identity.published",v=>[v]);
    const bind=binary({id:"fixture.identity.bind",left:source,right:selector,out:published,
      index:{left:v=>v.value.owner,right:v=>v.value.owner},
      apply(l,r){return l.value.owner===r.value.owner?l.value.owner:undefined;}});
    const g=compileGrammar({lexicalPorts:[source,selector],phraseRules:[bind]});
    const seeds=[lexeme(source,0,1,{owner:a},a),lexeme(source,0,1,{owner:b},b),lexeme(selector,1,2,{owner:b},socketA)];
    for(const input of [seeds,seeds.slice().reverse()]){
      const chart=g.parse(2,input);
      expect(chart.at(source,0,1)).toHaveLength(2);
      const chosen=chart.best(published);
      expect(chosen?.value).toBe(b);
      expect(chosen?.proof.kind==="binary" && chosen.proof.left.proof.kind==="lexical" &&
        chosen.proof.left.proof.source).toBe(b);
    }
  });
  it("does not invent unrestricted binary parses for a source-anchored linear construction",()=>{
    const chip=port<number>("fixture.n",v=>[v]),row=port<number>("fixture.row",v=>[v]);
    const first=unary({id:"fixture.start",atStart:true,input:chip,out:row,apply:v=>v.value});
    const append=binary({id:"fixture.append",atStart:true,left:row,right:chip,out:row,apply:(l,r)=>l.value+r.value});
    const g=compileGrammar({lexicalPorts:[chip],phraseRules:[append,first]});
    for(const n of [2,4,8,16,32]){
      const chart=g.parse(n,Array.from({length:n},(_,j)=>lexeme(chip,j,j+1,1,{j})));
      expect(chart.best(row)?.value).toBe(n);
      expect(chart.metrics.binaryAttempts).toBe(n-1);expect(chart.metrics.unaryAttempts).toBe(1);
      expect(chart.metrics.states).toBe(n+n);
      expect(chart.metrics.spans).toBeLessThanOrEqual(n+n);
    }
  });
  it("rejects equal-width cycles rather than silently truncating a guessed recursion depth",()=>{
    const p=port<string>("fixture.cycle-p",v=>v),q=port<string>("fixture.cycle-q",v=>v);
    expect(()=>compileGrammar({lexicalPorts:[p],phraseRules:[
      unary({id:"p-q",input:p,out:q,apply:v=>v.value}),
      unary({id:"q-p",input:q,out:p,apply:v=>v.value})]})).toThrow(/cycl/i);
  });
  it("cannot use an unlicensed lexical offer to skip a required ownership-changing operation",()=>{
    const g=compileGrammar({lexicalPorts:[bead,slot],phraseRules:[exact,toSeal]});
    const shadow=port<string>("fixture.seal",v=>v);
    for(const p of [seal,shadow])expect(()=>g.parse(1,[lexeme(p,0,1,"a/blue/warm",{surface:"untested"})])).toThrow();
    // A genuinely lexical and derived terminal is allowed only when the grammar declares it.
    const dual=compileGrammar({lexicalPorts:[bead,slot,seal],phraseRules:[exact,toSeal]});
    expect(dual.parse(1,[lexeme(seal,0,1,"licensed",{surface:"licensed"})]).best(seal)?.proof.kind).toBe("lexical");
  });
  it("does not erase a derived owner that a later binder can distinguish, even if a module supplies a lossy key",()=>{
    const source=port<{owner:object}>("opaque.source",()=>"identical");
    const candidate=port<{owner:object}>("opaque.derived",()=>"identical");
    const peer=port<object>("opaque.peer",()=>"identical");
    const accepted=port<string>("opaque.result",s=>s);
    const a={text:"same"},b={text:"same"};
    const left=unary({id:"opaque.project",input:source,out:candidate,apply:row=>({owner:row.value.owner})});
    const right=binary({id:"opaque.select",left:candidate,right:peer,out:accepted,
      apply:(c,p)=>c.value.owner===p.value?"matched":undefined});
    const g=compileGrammar({lexicalPorts:[source,peer],phraseRules:[left,right]});
    const ea=lexeme(source,0,1,{owner:a},a,10),eb=lexeme(source,0,1,{owner:b},b,0);
    for(const recipient of [a,b]){
      const rows=g.parse(2,[ea,eb,lexeme(peer,1,2,recipient,recipient)]);
      expect(rows.at(candidate,0,1)).toHaveLength(2);
      const proof=rows.best(accepted)?.proof;
      expect(proof?.kind==="binary" && proof.left.proof.kind==="unary" &&
        proof.left.proof.input.proof.kind==="lexical" && proof.left.proof.input.proof.source).toBe(recipient);
    }
  });
});
