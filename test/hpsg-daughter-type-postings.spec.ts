import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { emptySynsem, lexicalSign, type HpsgGrammar, type HpsgPhraseRule, type HpsgType } from "../src/hpsg/signature";
import { HPSG_TYPE_SYSTEM } from "../src/hpsg/type-system";
import { tokenize } from "../src/parser";

it("preserves wildcard, parent conjunction, and declaration order after a grammar expands", () => {
  const name = (part: string) => ("dot-posting-" + part) as HpsgType;
  const a = name("parent-a"), b = name("parent-b"), child = name("child"), right = name("right");
  const irrelevant = name("irrelevant");
  for (const type of [a, b, right, irrelevant, name("mother")]) HPSG_TYPE_SYSTEM.addType({name: type, parents: ["sign"]});
  HPSG_TYPE_SYSTEM.addType({name: child, parents: [b, a]});
  const run = (expand: boolean) => {
    const tokens = tokenize("take tablet");
    const calls: string[] = [];
    type Context = { tokens: typeof tokens };
    const rule = (id: string, left?: HpsgType, right?: HpsgType): HpsgPhraseRule<Context> => ({
      admission: "exhaustive" as const,
      id, left, right,
      combine(_context, first, second) {
        calls.push(id);
        if (id === "inherited-a") return lexicalSign({type: name("mother"), rule: id,
          tokens: [...first.tokens, ...second.tokens], synsem: emptySynsem(), score: 3});
      }
    });
    const both = rule("both", b, right);
    both.daughterKeys = [{}, {left: sign => sign.type === child}];
    const rules = [rule("inherited-a", a, right), rule("wildcard"), both, rule("right-only", undefined, right)];
    if (expand) for (let i = 0; i < 128; i++) rules.splice(1, 0, rule("unrelated-" + i, irrelevant, irrelevant));
    const grammar: HpsgGrammar<Context> = {
      lexicalRules: [{ id: "posting-fixture", type: "sign", match: (context, index) => [lexicalSign({
        type: index ? right : child, rule: "posting-fixture", tokens: [context.tokens[index]], synsem: emptySynsem()
      })] }],
      phraseRules: rules
    };
    const result = parseHpsgChart({tokens}, grammar);
    return {calls, best: result.best?.type};
  };
  const expected = {calls: ["inherited-a", "wildcard", "both", "right-only"], best: name("mother")};
  expect(run(false)).toEqual(expected);
  expect(run(true)).toEqual(expected);
  HPSG_TYPE_SYSTEM.addType({name: child, parents: [b]});
  expect(run(true).calls).toEqual(["wildcard", "both", "right-only"]);
});

it("activates a declared value only when an actual matching daughter becomes available", () => {
  const tokens = tokenize("wash hands then");
  type Context = { tokens: typeof tokens };
  const mother = "dot-demand-result" as HpsgType;
  HPSG_TYPE_SYSTEM.addType({ name: mother, parents: ["sign"] });
  const siteCode = (sign: ReturnType<typeof lexicalSign>) => sign.synsem.valence.site?.coding?.code;
  const target = (sign: ReturnType<typeof lexicalSign>) => sign.synsem.cont.clauseKind;
  const fixture = (count: number, lazy: boolean) => {
    const calls: string[] = [];
    const phraseRules: HpsgPhraseRule<Context>[] = [{
      admission: "exhaustive" as const,
      id: "late-site", left: "method-sign", right: "event-modifier-sign",
      combine(_context, l, r) {
        calls.push("late-site");
        return lexicalSign({ type: "site-sign", rule: "late-site", tokens: [l.tokens[0], r.tokens[0]],
          synsem: { ...emptySynsem(), valence: { site: { coding: { code: "compatible" } } } }, score: 5 });
      }
    }];
    for (let i = 0; i < count; i++) phraseRules.push({
      admission: "exhaustive" as const,
      id: "inert-coding-" + i, left: "site-sign", right: "connector-sign",
      daughterKeys: [{ leftValue: { read: siteCode, equals: "inert-" + i } }],
      combine() { throw new Error("An incompatible declared feature cannot license this mother"); }
    });
    for (let i = 0; i < count; i++) phraseRules.push({
      admission: "exhaustive" as const,
      id: "inert-right-" + i, left: "site-sign", right: "connector-sign",
      daughterKeys: [{ leftValue: { read: siteCode, equals: "compatible" },
        rightValue: { read: target, equals: "procedure" } }],
      combine() { throw new Error("Both necessary values must be present"); }
    });
    for (let i = 0; i < 2; i++) phraseRules.push({
      admission: "exhaustive" as const,
      id: "compatible-" + i, left: "site-sign", right: "connector-sign",
      daughterKeys: [{ leftValue: { read: siteCode, equals: "compatible" },
        ...(i ? { rightValue: { read: target, equals: "administration" } } : {}) }],
      combine(_context, l, r) {
        calls.push("compatible-" + i);
        return lexicalSign({ type: mother, rule: "compatible-" + i,
          tokens: [...l.tokens, ...r.tokens], synsem: emptySynsem(), score: 10 + i });
      }
    });
    const grammar: HpsgGrammar<Context> = {
      lexicalRules: [{ id: "scoped-source", type: "sign", match: (ctx, index) => [lexicalSign({
        type: index === 0 ? "method-sign" : index === 1 ? "event-modifier-sign" : "connector-sign",
        rule: "scoped-source", tokens: [ctx.tokens[index]],
        synsem: index === 2 ? { ...emptySynsem(), cont: { clauseKind: "administration" } } : emptySynsem()
      })] }],
      phraseRules
    };
    const result = parseHpsgChart({ tokens }, grammar, {}, undefined, lazy);
    return { calls, type: result.best?.type, score: result.best?.score };
  };
  expect(fixture(512, true)).toEqual(fixture(0, false));
  expect(fixture(512, false)).toEqual(fixture(512, true));
  expect(fixture(0, true)).toEqual({
    calls: ["late-site", "compatible-0", "compatible-1"], type: mother, score: 11
  });
});

it("opens many late value demands from their reached entries without sweeping the typed chart", () => {
  const tokens = tokenize("left right");
  type Context = { tokens: typeof tokens };
  let reads = 0;
  const actualValue = (sign: ReturnType<typeof lexicalSign>) => {
    reads++;
    return sign.synsem.valence.site?.text;
  };
  const run = (count: number) => {
    reads = 0;
    const offered: string[] = [];
    const rules: HpsgPhraseRule<Context>[] = [];
    const left: ReturnType<typeof lexicalSign>[] = [];
    for (let i = 0; i < count; i++) {
      const value = "site-" + i, synsem = emptySynsem();
      synsem.valence.site = { text: value, source: "text" };
      left.push(lexicalSign({ type: "site-sign", rule: "distinct-live-values",
        tokens: [tokens[0]], synsem, score: 1 }));
      rules.push({
        admission: "exhaustive" as const,
        id: "accept-" + value, left: "site-sign", right: "connector-sign",
        daughterKeys: [{ leftValue: { read: actualValue, equals: value } }],
        combine(_ctx, sign) {
          if (sign.synsem.valence.site?.text !== value) throw new Error("unexpected daughter value");
          offered.push(value);
          return undefined;
        }
      });
    }
    const right = lexicalSign({ type: "connector-sign", rule: "late-right",
      tokens: [tokens[1]], synsem: emptySynsem() });
    const grammar: HpsgGrammar<Context> = {
      lexicalRules: [{ id: "typed-value-history", type: "sign", match: (_ctx, i) => i ? [right] : left }],
      phraseRules: rules
    };
    parseHpsgChart({ tokens }, grammar, {}, undefined, true);
    return { reads, offered };
  };
  const small = run(32), large = run(128);
  expect(large.offered).toHaveLength(128);
  for (let i = 0; i < large.offered.length; i++) expect(large.offered[i]).toBe("site-" + i);
  expect(large.reads).toBeLessThanOrEqual(5 * small.reads);
});

it("refines actual daughters before joining and preserves the order of surviving rules and alternatives", () => {
  const tokens = tokenize("left right");
  type Context = { tokens: typeof tokens };
  const run = (width: number, indexed: boolean) => {
    const calls: string[] = [];
    let tested = 0, offers = 0, reads = 0, factories = 0;
    const coordinates = new Map<ReturnType<typeof lexicalSign>, number>();
    const members = [tokens[0], tokens[1]].map(token => {
      const signs = [];
      for (let i = 0; i < width; i++) {
        const synsem = emptySynsem();
        synsem.valence.site = { text: "region-" + i, source: "text" };
        const sign = lexicalSign({ type: "site-sign", rule: "region", tokens: [token], synsem });
        coordinates.set(sign, i);
        signs.push(sign);
      }
      return signs;
    });
    const code = (s: ReturnType<typeof lexicalSign>) => {
      const i = coordinates.get(s)!;
      return i === width - 1 ? undefined : i % 3;
    };
    const side = (s: ReturnType<typeof lexicalSign>) => coordinates.get(s)! % 2;
    const rule: HpsgPhraseRule<Context> = {
      admission: "exhaustive" as const,
      id: "region-compatible", left: "site-sign", right: "site-sign", daughterKeys: [{}, {}],
      combine(_ctx, l, r) {
        offers++;
        if ((code(l) === undefined || code(r) === undefined || code(l) === code(r)) && side(l) !== side(r))
          calls.push("match-" + coordinates.get(l) + "-" + coordinates.get(r));
        return undefined;
      }
    };
    if (indexed) rule.daughterRelation = () => {
      factories++;
      return [{
        left(s) { reads++; return code(s); },
        right(s) { reads++; return code(s); },
        admits(a, b) { tested++; return a === b; }
      }, {
        left: side, right: side,
        admits(a, b) { tested++; return a !== b; }
      }];
    };
    parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "region", type: "sign", match: (_ctx, i) => members[i] }],
      phraseRules: [rule, {
        admission: "exhaustive" as const,
        id: "next-rule", left: "site-sign", right: "site-sign",
        combine(_ctx, l, r) {
          calls.push("next-" + coordinates.get(l) + "-" + coordinates.get(r));
          return undefined;
        }
      }]
    }, {});
    return { calls, offers, reads, tested, factories };
  };
  const all = run(48, false), grouped = run(48, true);
  expect(grouped.calls).toEqual(all.calls);
  expect(all.offers).toBe(48 * 48);
  expect(grouped.offers).toBe(all.calls.length - all.offers);
  expect(grouped.factories).toBe(1);
  expect(grouped.reads).toBeLessThanOrEqual(96);
  expect(grouped.tested).toBeLessThan(all.offers);
});

it("joins the two sides of an unparsed interval through the actual binding", () => {
  const tokens = tokenize("left opaque right");
  type Context = { tokens: typeof tokens };
  const index = (sign: ReturnType<typeof lexicalSign>) => Number(sign.synsem.valence.site!.text);
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const hits: number[] = [];
    let comparisons = 0;
    const grammar: HpsgGrammar<Context> = {
      lexicalRules: [{ id: "local-binding", type: "site-sign", match(ctx, at) {
        if (at === 1) return [];
        return Array.from({ length: n }, (_, i) => {
          const synsem = emptySynsem();
          synsem.valence.site = { text: String(at ? n - 1 - i : i), source: "text" };
          return lexicalSign({ type: "site-sign", rule: "local-binding", tokens: [ctx.tokens[at]], synsem });
        });
      } }],
      phraseRules: [{
        admission: "exhaustive" as const,
        id: "across", acrossUnparsed: true,
        daughterRelation(_, gaps) {
          expect(gaps?.get(1)).toBe(2);
          return {
            left: index, right: index,
            keys(term, _, emit) { emit(term); },
            admits(a, b) { comparisons++; return a === b; }
          };
        },
        combine(_, left, right) {
          expect(index(left)).toBe(index(right));
          hits.push(index(left));
          return undefined;
        }
      }]
    };
    parseHpsgChart({ tokens }, grammar);
    expect(hits).toEqual(Array.from({ length: n }, (_, i) => i));
    expect(comparisons).toBeLessThanOrEqual(4 * n - 2);
  }
});

it("delivers one correlated posting for overlapping alternatives of the same rule", () => {
  const tokens = tokenize("wash hands");
  type Context = { tokens: typeof tokens };
  const read = [0, 0], match = (at: number) => (s: ReturnType<typeof lexicalSign>) => {
    read[at]++;
    return s.span.start === at;
  };
  const shared = { left: match(0), right: match(1) };
  const calls: string[] = [];
  const grammar: HpsgGrammar<Context> = {
    lexicalRules: [{ id: "operand", type: "sign", match: (ctx, at) =>
      [lexicalSign({ type: "sign", rule: "operand", tokens: [ctx.tokens[at]], synsem: emptySynsem() })] }],
    phraseRules: [{
      admission: "exhaustive" as const,
      id: "union", daughterKeys: Array.from({ length: 80 }, () => ({ ...shared })),
      combine() { calls.push("union"); return undefined; }
    }, {
      admission: "exhaustive" as const,
      id: "disjoint", daughterKeys: [{ left: shared.left, right: shared.left }, { left: shared.right, right: shared.right }],
      combine() { calls.push("disjoint"); return undefined; }
    }]
  };
  parseHpsgChart({ tokens }, grammar);
  expect(calls).toEqual(["union"]);
  for (const count of read) expect(count).toBeLessThanOrEqual(6);
});

it("requires both observed values to belong to the same alternative", () => {
  const tokens = tokenize("left right");
  type Context = { tokens: typeof tokens };
  let reads = 0;
  const read = (s: ReturnType<typeof lexicalSign>) => { reads++; return s.synsem.valence.site?.text; };
  const keys = Array.from({ length: 128 }, (_, i) => ({
    leftValue: { read, equals: String(i) }, rightValue: { read, equals: String(127 - i) }
  }));
  const calls: string[] = [];
  const grammar: HpsgGrammar<Context> = {
    lexicalRules: [{ id: "region", type: "site-sign", match: (ctx, at) =>
      ["0", "126", "1"].map(text => {
        const synsem = emptySynsem();
        synsem.valence.site = { text, source: "text" };
        return lexicalSign({ type: "site-sign", tokens: [ctx.tokens[at]], rule: "region", synsem });
      }) }],
    phraseRules: [{
      admission: "exhaustive" as const,
      id: "binding", left: "site-sign", right: "site-sign", daughterKeys: keys,
      combine(_, left, right) { calls.push(left.synsem.valence.site!.text + "/" + right.synsem.valence.site!.text); return undefined; }
    }]
  };
  parseHpsgChart({ tokens }, grammar, {}, undefined, true);
  expect(calls).toEqual(["126/1", "1/126"]);
  expect(reads).toBeLessThanOrEqual(12);
});

it("resolves exact valence requests by owner in either agenda direction", () => {
  const tokens = tokenize("left gap right");
  type Context = { tokens: typeof tokens };
  for (const owner of [0, 2]) for (const n of [1, 2, 4, 8, 16, 32, 64]) {
    const entries = Array.from({ length: n }, (_, i) => i);
    const calls: string[] = [];
    let comparisons = 0;
    const id = (s: ReturnType<typeof lexicalSign>) => Number(s.synsem.valence.site!.text);
    const select = (label: string): HpsgPhraseRule<Context> => ({
      admission: "exhaustive" as const,
      id: label, left: "site-sign", right: "site-sign",
      selectedDaughters(_, s) {
        const start = 2 - owner;
        return s.span.start === owner ? [{ start, end: start + 1 }] : [];
      },
      daughterKeys: [{ right: s => id(s) % 2 === 0 }],
      daughterRelation() {
        return {
          left: id, right: id,
          keys(key, _, emit) { emit(key); },
          admits(a, b) { comparisons++; return a === b; }
        };
      },
      combine(_, left, right) {
        calls.push(label + id(left) + "/" + id(right));
        return undefined;
      }
    });
    parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "site", type: "site-sign", match: (ctx, at) => at === 1 ? [] : entries.map(i => {
        const synsem = emptySynsem();
        synsem.valence.site = { text: String(i), source: "text" };
        return lexicalSign({ type: "site-sign", rule: "site", tokens: [ctx.tokens[at]], synsem });
      }) }],
      phraseRules: [select("first"), select("second")]
    }, {}, undefined, true);
    const expected: string[] = [];
    for (const i of entries) if (i % 2 === 0) expected.push("first" + i + "/" + i, "second" + i + "/" + i);
    expect(calls).toEqual(expected);
    expect(comparisons).toBeLessThanOrEqual(4 * n);
  }
});

it("admits adjacent and separated daughter pairs, including a later phrase", () => {
  for (const gap of [false, true]) {
    const tokens = tokenize(gap ? "alpha gap beta gamma" : "alpha beta gamma");
    const calls: { acrossUnparsed: boolean; left: number[]; right: number[] }[] = [];
    const middle = gap ? 2 : 1;
    const rule = (acrossUnparsed: boolean): HpsgPhraseRule<{ tokens: typeof tokens }> => ({
      admission: "exhaustive" as const,
      id: acrossUnparsed ? "gap" : "adjacent", left: "site-sign", right: "site-sign", acrossUnparsed: acrossUnparsed || undefined,
      daughterRelation: () => ({
        left: sign => sign.span.end, right: sign => sign.span.start,
        admits(a, b) { return Number(a) + Number(acrossUnparsed) === b; }
      }),
      combine(_, left, right) {
        calls.push({ acrossUnparsed, left: [left.span.start, left.span.end],
          right: [right.span.start, right.span.end] });
        if (left.span.start === middle)
          return lexicalSign({ type: "site-sign", tokens: [...left.tokens, ...right.tokens],
            rule: "combined", synsem: emptySynsem() });
      }
    });
    parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "atom", type: "site-sign", match: (ctx, at) =>
        gap && at === 1 ? [] : [lexicalSign({ type: "site-sign", tokens: [ctx.tokens[at]],
          rule: "atom", synsem: emptySynsem() })] }],
      phraseRules: [rule(false), rule(true)]
    });
    expect(calls).toEqual([
      { acrossUnparsed: gap, left: [0, 1], right: [middle, middle + 1] },
      { acrossUnparsed: false, left: [middle, middle + 1], right: [middle + 1, tokens.length] },
      { acrossUnparsed: gap, left: [0, 1], right: [middle, tokens.length] }
    ]);
  }
});
