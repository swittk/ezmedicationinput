import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

const cases = [];
for (const gate of ["left", "right", "both"]) {
  for (const order of ["read", "write"])
    for (const access of ["lookup", "captured", "unrelated", "retirement", "sibling", "table", "otherKey", "ownTable", "point", "future", "frontier", "length", "holes", "keys", "has"]) cases.push({ gate, order, access });
}

it.each(cases)("observes $access support at $gate with $order first", ({ gate, order, access }) => {
  const tokens = tokenize("one two three four");
  type Context = { tokens: typeof tokens };
  type Rule = HpsgPhraseRule<Context>;
  const make = (type: HpsgSign["type"], start: number, end: number, score = 1) =>
    lexicalSign({ type, tokens: tokens.slice(start, end), rule: "test.seed", score,
      synsem: { head: { dose: { value: start + 1 } }, valence: {}, cont: {} } });
  const left = make("site-sign", 0, 2), right = make("connector-sign", 2, 4);
  const first = make(left.type, 0, 2, 2), second = make(right.type, 2, 4, 2);
  const rows = [[left, make("dose-sign", 0, 1)], [make("method-sign", 1, 2)],
    [right, make("event-modifier-sign", 2, 3)], [make("instruction-sign", 3, 4)]];
  const replace = (i: number, result: HpsgSign): Rule => ({
    id: "replace-" + i, admission: "exhaustive", left: rows[i][1].type, right: rows[i + 1][0].type,
    combine: () => result
  });
  const a = {}, b = {}, p = {}, q = {};
  const facts = new Map<HpsgSign, HpsgSign>();
  const usesTable = access === "table" || access === "otherKey" || access === "ownTable";
  const seen: HpsgSign[][] = [];
  const calls: string[] = [];
  const marker = make("clause-sign", 0, 4, 10), success = make("clause-sign", 0, 4, 100);
  marker.synsem.head.dose!.value = 19;
  const original = make("clause-sign", 0, 4, 5);
  original.synsem.head.dose!.value = access === "sibling" || access === "point" ? 18 : 19;
  if (access === "retirement" || access === "sibling" || access === "point") rows[0].push(original);
  success.synsem.head.dose!.value = 99;
  let visible = () => false;
  const read: Rule = {
    id: "reader", admission: "join", left: left.type, right: right.type,
    daughterPorts: () => ({ left: () => a, right: () => b }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_, l, r, accept) {
      if (usesTable) accept?.observeLive?.(() => facts.get(l));
      const ready = usesTable ? facts.get(l) === marker : visible();
      if (access === "ownTable" && !ready) facts.set(l, marker);
      calls.push(ready ? "present" : "missing");
      seen.push([l, r]);
      return ready ? success : undefined;
    }
  };
  const write: Rule = {
    id: "writer", admission: "join", left: left.type, right: right.type,
    daughterPorts: () => ({ left: () => a, right: () => b }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_, l, r) {
      calls.push("publish");
      if (usesTable) facts.set(access === "table" ? l : r, marker);
      return marker;
    }
  };
  const closure: HpsgLexicalClosure<Context> = {
    rule: read, apply() {}, resolve: () => undefined,
    daughterFactors(_, byStart) {
      const at = access === "unrelated" ? 1 : 0;
      const captured = byStart[at];
      const width = captured!.length, last = width - 1;
      if (!(0 in byStart) || 4 in byStart || Object.keys(byStart).indexOf("4") >= 0) throw new Error("Changed index holes");
      visible = () => (access === "captured" ? captured : byStart[at])?.some(entry => entry.sign === marker) === true;
      if (access === "retirement" || access === "sibling") {
        const slot = captured?.find(entry => entry.sign === original);
        if (!slot) throw new Error("Missing initial slot");
        visible = () => !slot.sign;
      }
      if (access === "point") visible = () => captured?.[last].sign === marker;
      if (access === "future") visible = () => captured?.[width + 1]?.sign === marker;
      if (access === "frontier") visible = () => captured?.[captured.length - 1]?.sign === marker;
      if (access === "length") visible = () => captured!.length > width + 1;
      if (access === "keys") visible = () => Object.keys(captured!).length > width + 1;
      if (access === "has") visible = () => width + 1 in captured!;
      if (access === "holes") visible = () => !!byStart[4]?.length;
      return {
        dependencies: [p, q],
        project: sign => gate !== "right" && sign.type === left.type ? { left: p } :
          gate !== "left" && sign.type === right.type ? { right: q } : undefined,
        unmet(_root, visit) { visit(p); visit(q); }
      };
    }
  };
  const result = parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "seed", type: "sign", match: (_, i) => rows[i] }],
    phraseRules: [...(order === "write" ? [write, read] : [read, write]), replace(0, first), replace(2, second)]
  }, { bestOnly: true }, closure, true);
  const relevant = access !== "unrelated" && access !== "sibling" && access !== "otherKey" && access !== "point" && access !== "holes";
  expect(result.best?.score).toBe(relevant ? 100 : 10);
  expect(calls).toEqual(order === "write" ? access === "ownTable" ? ["publish", "missing", "present"] : ["publish", relevant ? "present" : "missing"] :
    relevant ? ["missing", "publish", "present"] : ["missing", "publish"]);
  for (const [l, r] of seen) {
    expect(l).toBe(first);
    expect(r).toBe(second);
  }
});

it.each(["start","end"] as const)("renews a lexical negative after the first %s boundary publication", side => {
 const tokens=tokenize("one two three four"),context={tokens};
 const make=(start:number,end:number,score:number,value:number,type:HpsgSign["type"]="dose-sign")=>lexicalSign({
  tokens:tokens.slice(start,end),type,rule:"test.boundary",score,synsem:{head:{dose:{value}},valence:{},cont:{}}});
 const left=make(0,1,1,1),right=make(1,4,1,2);
 const start=side==="start"?2:1,cut=start+1,end=cut+1;
 // The lexical closure can synthesize local daughters before publishing a
 // combined witness. Each offer keeps the exact adjacent daughter extent.
 const writer=make(start,cut,1,3),tail=make(cut,end,1,4);
 const marker=make(start,end,10,5,"clause-sign"),result=make(0,4,100,6,"clause-sign");
 const calls:string[]=[],receipts:(HpsgSign|undefined)[]=[];let visible=()=>false;
 const rule:HpsgPhraseRule<typeof context>={id:"test.first-boundary",admission:"join",
  left:"dose-sign",right:"dose-sign",daughterPorts:()=>({left:s=>s.synsem.head.dose!,right:s=>s.synsem.head.dose!}),
  daughterRelation:()=>({left:()=>1,right:()=>1,admits:()=>true}),
  combine(_c,l,r){
   if(l===writer&&r===tail){calls.push("write");return marker;}
   if(l!==left||r!==right)return;
   calls.push("read");return visible()?result:undefined;
  }};
 const closure:HpsgLexicalClosure<typeof context>={rule,pending:()=>true,
  apply(_m,_end,starting,ending,offer){
   const read=side==="start"?()=>starting(start):()=>ending(end);
   expect(read()).toBeUndefined();
   visible=()=>!!read()?.some(entry=>entry.sign===marker);
   receipts.push(offer(left,right),offer(left,right),offer(writer,tail),offer(left,right),offer(left,right));
  }};
 const actual=parseHpsgChart(context,{lexicalRules:[{id:"seed",type:"sign",
  match:(_,i)=>i===0?[left]:i===1?[right]:[]}],phraseRules:[rule]},{bestOnly:true},closure,true);
 console.log(side,calls,receipts.map(s=>s?.score),"best",actual.best?.score);
 expect(receipts).toEqual([undefined,undefined,marker,result,result]);
 expect(calls).toEqual(["read","write","read"]);
 expect(actual.best).toBe(result);
});


it.each([
  { kind: "append", view: false }, { kind: "retirement", view: false },
  { kind: "append", view: true }, { kind: "retirement", view: true }
] as const)(
  "renews an explicit native slot observation after $kind publication through engine view $view",
  ({ kind, view }) => {
    const tokens = tokenize("one two three four");
    type Context = { tokens: typeof tokens };
    type Rule = HpsgPhraseRule<Context>;
    const make = (type: HpsgSign["type"], start: number, end: number, score = 1) =>
      lexicalSign({ type, tokens: tokens.slice(start, end), rule: "native-keyed-source", score,
        synsem: { head: { dose: { value: start + 1 } }, valence: {}, cont: {} } });
    const left = make("site-sign", 0, 2), right = make("connector-sign", 2, 4);
    const first = make(left.type, 0, 2, 2), second = make(right.type, 2, 4, 2);
    const rows = [[left, make("dose-sign", 0, 1)], [make("method-sign", 1, 2)],
      [right, make("event-modifier-sign", 2, 3)], [make("instruction-sign", 3, 4)]];
    const marker = make("clause-sign", 0, 4, 10);
    const success = make("clause-sign", 0, 4, 100);
    const prior = make("clause-sign", 0, 4, 5);
    marker.synsem.head.dose!.value = prior.synsem.head.dose!.value = 19;
    success.synsem.head.dose!.value = 99;
    if (kind === "retirement") rows[0].push(prior);
    let actualRow: readonly { readonly sign?: HpsgSign }[] | undefined;
    let actualSlot: { readonly sign?: HpsgSign } | undefined;
    let viewRow: typeof actualRow, viewSlot: typeof actualSlot;
    const calls: string[] = [], pairs: HpsgSign[][] = [];
    const a = {}, b = {}, p = {}, q = {};
    const read: Rule = {
      id: "native-keyed-reader", admission: "join", left: left.type, right: right.type,
      daughterPorts: () => ({ left: () => a, right: () => b }),
      daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
      combine(_context, l, r, accept) {
        if (!actualRow || kind === "retirement" && !actualSlot) throw new Error("Missing actual chart slot");
        const visible = kind === "retirement" ? () => !actualSlot!.sign :
          () => actualRow!.some(entry => entry.sign === marker);
        // The reader can name either engine alias. Read the real raw slot
        // in the getter so an automatic view trap cannot mask keyed identity.
        const target = kind === "retirement" ? (view ? viewSlot : actualSlot) : (view ? viewRow : actualRow);
        if (!target) throw new Error("Missing engine observation target");
        accept?.observeLive?.(visible, target, kind === "retirement" ? "sign" : "length");
        const ready = visible();
        calls.push(ready ? "present" : "missing");
        pairs.push([l, r]);
        return ready ? success : undefined;
      }
    };
    const write: Rule = {
      id: "native-keyed-writer", admission: "join", left: left.type, right: right.type,
      daughterPorts: () => ({ left: () => a, right: () => b }),
      daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
      combine() { calls.push("publish"); return marker; }
    };
    const replacement = (index: number, result: HpsgSign): Rule => ({
      id: "native-keyed-replacement-" + index, admission: "exhaustive",
      left: rows[index][1].type, right: rows[index + 1][0].type,
      combine: () => result
    });
    const closure: HpsgLexicalClosure<Context> = {
      rule: read, apply() {}, resolve: () => undefined,
      prepare(_context, _lexicalEnd, starting) {
        // This existing native callback receives the actual chart entries.
        // No proxy property read supplies an unrelated subscription.
        actualRow = starting(0);
        actualSlot = actualRow?.find(entry => entry.sign === prior);
      },
      daughterFactors(_context, starting) {
        // These are the original views supplied by the chart, captured
        // before the native reader runs; there is no caller-created proxy.
        viewRow = starting[0];
        viewSlot = viewRow?.find(entry => entry.sign === prior);
        return { dependencies: [p, q],
          project: sign => sign.type === left.type ? { left: p } :
            sign.type === right.type ? { right: q } : undefined,
          unmet(_root, visit) { visit(p); visit(q); } };
      }
    };
    const actual = parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "native-keyed-seed", type: "sign", match: (_context, i) => rows[i] }],
      phraseRules: [read, write, replacement(0, first), replacement(2, second)]
    }, { bestOnly: true }, closure, true);
    expect(actual.best).toBe(success);
    expect(calls).toEqual(["missing", "publish", "present"]);
    for (const [l, r] of pairs) {
      expect(l).toBe(first);
      expect(r).toBe(second);
    }
  }
);
