import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

function selected(mode: "eager" | "qualified" | "reopen") {
  const tokens = tokenize("left right");
  type Context = { tokens: typeof tokens };
  const make = (start: number, end: number, dose: number, rule: string, score = 1) =>
    lexicalSign({ type: "dose-sign", tokens: tokens.slice(start, end), score, rule,
      synsem: { head: { dose: { value: dose, unit: "tab" } }, valence: {}, cont: {} } });
  const a = make(0, 1, 1, "first"), b = make(1, 2, 2, "second");
  const low = make(0, 2, 3, "ordinary", 1), high = make(0, 2, 4, "owned", 4);
  const offered: string[] = [], materialized: string[] = [];
  const join = (value: typeof low): HpsgPhraseRule<Context> => ({
    admission: "exhaustive" as const,
    id: value.evidence[0].rule,
    combine(_context, left, right, accept) {
      if (left !== a || right !== b) return;
      offered.push(value.evidence[0].rule);
      if (accept && !accept(value.type, 0, 2, value.synsem, 2, value.score, value.evidence.length)) return;
      materialized.push(value.evidence[0].rule);
      return value;
    }
  });
  const rule = join(low);
  const lexicalClosure: HpsgLexicalClosure<Context> = {
    rule,
    apply() {},
    resolve: () => false,
    directiveDomains: () => mode === "eager" ? undefined : ({
      admits: () => true,
      admitsMother: (_type, start, end, synsem) => start !== 0 || end !== 2 || synsem.head.dose?.value !== 3,
      owns: sign => sign === high
    })
  };
  const result = parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "word", type: "dose-sign", match: (_, start) => [start ? b : a] }],
    phraseRules: mode === "qualified" ? [rule, join(high)] : [rule]
  }, { bestOnly: true }, lexicalClosure, true);
  return { offered, materialized, best: result.best?.evidence[0].rule };
}

it("an owned root defers the incompatible signed mother before it is materialized", () => {
  expect(selected("qualified")).toEqual({
    offered: ["ordinary", "owned"], materialized: ["owned"], best: "owned"
  });
});

it("reopens excluded native work when no root establishes ownership", () => {
  expect(selected("reopen")).toEqual({
    offered: ["ordinary", "ordinary"], materialized: ["ordinary"], best: selected("eager").best
  });
});

it.each(["left", "right"])("preserves an interleaved held pair after %s support replacement", side => {
  const tokens = tokenize("aa bb cc dd ee ff");
  type Context = { tokens: typeof tokens };
  type Sign = ReturnType<typeof lexicalSign>;
  const rows: Sign[][] = tokens.map(() => []);
  const make = (type: Sign["type"], start: number, width: number, text: string, score = 1) =>
    lexicalSign({ type, rule: "proof", tokens: tokens.slice(start, start + width), score,
      synsem: { head: {}, valence: { site: { text, source: "text" } }, cont: {} } });
  const inverse = side === "right";
  const at = inverse ? 2 : 0, other = inverse ? 0 : 4;
  const fixed = inverse ? "connector-sign" : "site-sign";
  const first = make(fixed, at, 4, "a"), later = make(fixed, at, 4, "b");
  const preferred = make(fixed, at, 4, "a", 5);
  const partner = make(inverse ? "site-sign" : "connector-sign", other, 2, "partner");
  rows[at].push(first);
  const seed = (pos: number, width: number, type: Sign["type"]) => {
    const sign = make(type, pos, width, type);
    rows[pos].push(sign);
    return sign;
  };
  const u = seed(other, 1, "method-sign"), v = seed(other + 1, 1, "dose-sign");
  const m = seed(at, 2, "method-sign"), n = seed(at + 2, 2, "dose-sign");
  const setup: HpsgPhraseRule<Context> = {
    id: "setup", admission: "exhaustive", left: u.type, right: v.type,
    combine: (_, l, r) => l === u && r === v ? partner : l === m && r === n ? later : undefined
  };
  // A's earliest representative precedes its partner. The next equivalent
  // representative follows the partner. Two intermediate mothers postpone
  // the preferred competitor until after both initial directions have run.
  const closure: HpsgLexicalClosure<Context> = {
    rule: setup, pending: () => true, resolve: () => undefined,
    apply(_modifiers, _end, _starts, _ends, offer) { offer(u, v); offer(m, n); },
    directiveDomains: () => ({ owns: () => false, admits: (i, j) => j - i < tokens.length })
  };
  const derive = (a: Sign, b: Sign, value: Sign): HpsgPhraseRule<Context> => ({
    id: "derive-" + value.type, admission: "exhaustive", left: a.type, right: b.type,
    combine: (_, l, r) => l === a && r === b ? value : undefined
  });
  const x = make("event-modifier-sign", at, 2, "x"), y = make("instruction-sign", at + 2, 2, "y");
  const from = (i: number, result: Sign) => derive(seed(i, 1, "prn-sign"), seed(i + 1, 1, "schedule-sign"), result);
  const low = {}, high = {}, opposite = {};
  const port = (sign: Sign) => sign.type !== fixed ? opposite : sign.score > 1 ? high : low;
  const observed: Sign[] = [];
  const reader: HpsgPhraseRule<Context> = {
    id: "consume", admission: "join", left: "site-sign", right: "connector-sign",
    daughterPorts: () => ({ left: port, right: port }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_context, l, r) { observed.push(inverse ? r : l); return undefined; }
  };
  parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "seeds", type: "sign", match: (_, i) => rows[i] }],
    phraseRules: [setup, from(at, x), from(at + 2, y), derive(x, y, preferred), reader]
  }, { bestOnly: true }, closure, true);
  expect(observed).toHaveLength(2);
  expect(observed).toContain(later);
  expect(observed).toContain(preferred);
});

it.each([false, true])("returns current lexical proof without another deduction, preexisting %s", preexisting => {
  const tokens = tokenize("first second");
  type Context = { tokens: typeof tokens };
  type Sign = ReturnType<typeof lexicalSign>;
  const make = (start: number, end: number, dose: number, score = 1) =>
    lexicalSign({ type: "dose-sign", tokens: tokens.slice(start, end), score, rule: "given",
      synsem: { head: { dose: { value: dose, unit: "tab" } }, valence: {}, cont: {} } });
  const a = make(0, 1, 1), b = make(1, 2, 2), c = make(1, 2, 3), d = make(1, 2, 4);
  const first = make(0, 2, 5, 1), next = make(0, 2, 5, 2);
  const calls: Sign[] = [], receipts: (Sign | undefined)[] = [];
  const rule: HpsgPhraseRule<Context> = {
    id: "proof", admission: "exhaustive", left: "dose-sign", right: "dose-sign",
    combine(_, left, right, accept) {
      calls.push(right);
      if (left !== a || right === d) return;
      const result = right === b ? first : next;
      if (accept && !accept(result.type, 0, 2, result.synsem, 2, result.score,
          result.evidence.length, undefined, result, result)) return;
      return result;
    }
  };
  const closure: HpsgLexicalClosure<Context> = {
    rule, pending: () => true,
    apply(_m, _n, _s, _e, offer) {
      receipts.push(offer(a, b), offer(a, b), offer(a, c), offer(a, b), offer(a, d), offer(a, d));
    }
  };
  parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "given", type: "dose-sign",
      match: (_, i) => i ? [b, c, d] : preexisting ? [a, first] : [a] }],
    phraseRules: [rule]
  }, { bestOnly: true }, closure, true);
  expect(receipts).toEqual([first, first, next, next, undefined, undefined]);
  expect(calls).toEqual([b, c, d]);
});


it.each([false, true])("renews lexical work after an observed row changes, initially successful %s", positive => {
  const tokens = tokenize("one two"), context = { tokens };
  const make = (start: number, end: number, score: number, value: number, type: "dose-sign" | "clause-sign" = "dose-sign") =>
    lexicalSign({ tokens: tokens.slice(start, end), type, rule: "test.live",
      score, synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
  const left = make(0, 1, 1, 1), right = make(1, 2, 1, 2), writer = make(0, 1, 1, 3);
  const marker = make(0, 2, 10, 4, "clause-sign"), result = make(0, 2, 100, 5, "clause-sign");
  const initial = positive ? make(0, 2, 5, 6, "clause-sign") : undefined;
  const calls: string[] = [], receipts: (typeof left | undefined)[] = [];
  let visible = () => false;
  const rule: HpsgPhraseRule<typeof context> = {
    id: "test.live-lexical", admission: "join", left: "dose-sign", right: "dose-sign",
    daughterPorts: () => ({ left: sign => sign.synsem.head.dose!, right: sign => sign.synsem.head.dose! }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_context, l, r) {
      if (r !== right) return;
      if (l === writer) { calls.push("write"); return marker; }
      if (l !== left) return;
      calls.push("read");
      return visible() ? result : initial;
    }
  };
  const closure: HpsgLexicalClosure<typeof context> = {
    rule, pending: () => true,
    apply(_modifiers, _end, starting, _ending, offer) {
      visible = () => !!starting(0)?.some(entry => entry.sign === marker);
      receipts.push(offer(left, right), offer(left, right), offer(writer, right),
        offer(left, right), offer(left, right));
    }
  };
  const actual = parseHpsgChart(context, {
    lexicalRules: [{ id: "given", type: "sign", match: (_, i) => i ? [right] : [left, writer] }],
    phraseRules: [rule]
  }, { bestOnly: true }, closure, true);
  expect(actual.best).toBe(result);
  expect(receipts).toEqual([initial, initial, marker, result, result]);
  expect(calls).toEqual(["read", "write", "read"]);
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
 expect(receipts).toEqual([undefined,undefined,marker,result,result]);
 expect(calls).toEqual(["read","write","read"]);
 expect(actual.best).toBe(result);
});

it("updates lexical miss dependencies even when its value stays absent", () => {
  const tokens = tokenize("one two three four five six seven eight nine");
  const context = { tokens };
  const make = (start: number, end: number, score: number, type: HpsgSign["type"] = "dose-sign") =>
    lexicalSign({ tokens: tokens.slice(start, end), type, rule: "test.port-dependency",
      score, synsem: { head: { dose: { value: score } }, valence: {}, cont: {} } });
  const left = make(0, 1, 1), right = make(1, 9, 2);
  const unrelated = make(2, 4, 3, "clause-sign"), eligibility = make(4, 6, 5, "clause-sign"),
    value = make(6, 8, 7, "clause-sign"), winner = make(0, 9, 100, "clause-sign");
  const writers = new Map<HpsgSign, [HpsgSign, HpsgSign]>();
  for (const marker of [unrelated, eligibility, value]) {
    const start = marker.span.start, end = marker.span.end;
    writers.set(make(start, start + 1, 11 + start), [make(start + 1, end, 23 + start), marker]);
  }
  const receipts: (HpsgSign | undefined)[] = [];
  let reads = 0, resolve = (): HpsgSign | undefined => undefined;
  const rule: HpsgPhraseRule<typeof context> = {
    id: "test.port-dependency", admission: "join", left: "dose-sign", right: "dose-sign",
    daughterPorts: () => ({ left: s => s.synsem.head.dose!, right: s => s.synsem.head.dose! }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_c, l, r) {
      const w = writers.get(l);
      if (w && w[0] === r) return w[1];
      if (l === left && r === right) { reads++; return resolve(); }
    }
  };
  const closure: HpsgLexicalClosure<typeof context> = {
    rule, pending: () => true,
    apply(_m, _end, starting, _ending, offer) {
      resolve = () => {
        if (!starting(4)?.some(e => e.sign === eligibility)) return;
        return starting(6)?.some(e => e.sign === value) ? winner : undefined;
      };
      receipts.push(offer(left, right));
      for (const [writer, [tail]] of writers) {
        offer(writer, tail);
        receipts.push(offer(left, right), offer(left, right));
      }
    }
  };
  const actual = parseHpsgChart(context, { lexicalRules: [{ id: "seed", type: "sign",
    match: (_, i) => i === 0 ? [left] : i === 1 ? [right] : [] }], phraseRules: [rule] },
    { bestOnly: true }, closure, true);
  expect(receipts).toEqual([undefined, undefined, undefined, undefined, undefined, winner, winner]);
  expect(reads).toBe(3);
  expect(actual.best).toBe(winner);
});


it("renews the same lexical request through retirement and renewed support", () => {
  const tokens = tokenize("one two three four"), context = { tokens };
  const make = (start: number, end: number, score: number, value: number, type: "dose-sign" | "clause-sign" = "dose-sign") =>
    lexicalSign({ tokens: tokens.slice(start, end), type, rule: "test.retirement",
      score, synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
  const left = make(0, 1, 1, 1), right = make(1, 4, 1, 2), tail = make(3, 4, 1, 3);
  const writers = [make(2, 3, 1, 4), make(2, 3, 1, 5), make(2, 3, 1, 6)];
  const gates = [make(2, 4, 10, 7, "clause-sign"), make(2, 4, 20, 7, "clause-sign"),
    make(2, 4, 30, 7, "clause-sign")];
  const result = make(0, 4, 100, 8, "clause-sign");
  let visible = () => false, reads = 0;
  const receipts: (HpsgSign | undefined)[] = [];
  const rule: HpsgPhraseRule<typeof context> = {
    id: "test.retirement", admission: "join", left: "dose-sign", right: "dose-sign",
    daughterPorts: () => ({ left: sign => sign.synsem.head.dose!, right: sign => sign.synsem.head.dose! }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_context, l, r) {
      if (r === tail) return gates[writers.indexOf(l)];
      if (l === left && r === right) { reads++; return visible() ? result : undefined; }
    }
  };
  const closure: HpsgLexicalClosure<typeof context> = {
    rule, pending: () => true,
    apply(_m, _end, starting, _ending, offer) {
      visible = () => !!starting(2)?.some(entry => entry.sign === gates[0] || entry.sign === gates[2]);
      receipts.push(offer(left, right), offer(left, right));
      for (const writer of writers) {
        offer(writer, tail);
        receipts.push(offer(left, right), offer(left, right));
      }
    }
  };
  const actual = parseHpsgChart(context, {
    lexicalRules: [{ id: "given", type: "sign", match: (_, i) => i === 0 ? [left] : i === 1 ? [right] : [] }],
    phraseRules: [rule]
  }, { bestOnly: true }, closure, true);
  expect(receipts).toEqual([undefined, undefined, result, result, undefined, undefined, result, result]);
  expect(reads).toBe(4);
  expect(actual.best).toBe(result);
});
