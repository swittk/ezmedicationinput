import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule } from "../src/hpsg/signature";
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
