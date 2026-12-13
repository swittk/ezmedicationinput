import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";
import { parseSig } from "../src/index";

// X, Y and Z form a partial parse of positions 1..4. In FIFO order
// (X Y) Z wins a tie over X (Y Z). Delaying X Y must preserve that proof.
function sample(mode: "eager" | "partial" | "closed" | "inspect" | "open", earlierScore = 2, withRival = false) {
  const tokens = tokenize("a b c d");
  const make = (start: number, end: number, value: number, rule: string, score = 1) =>
    lexicalSign({ type: "dose-sign", rule, tokens: tokens.slice(start, end), score,
      synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} } });
  const x = make(1, 2, 1, "x"), y = make(2, 3, 2, "y"), z = make(3, 4, 3, "z");
  const xy = make(1, 3, 4, "xy"), yz = make(2, 4, 5, "yz");
  const first = make(1, 4, 6, "first", earlierScore), second = make(1, 4, 6, "second", 2);
  const rival = make(1, 4, 8, "rival", 2);
  const root = make(0, 4, 7, "root");
  if (mode === "open") root.consumedTokenIndices = [0, 1, 3];
  const leaves = mode === "closed" || mode === "open" || mode === "inspect" ? [root, x, y, z] : [x, y, z];
  const calls: string[] = [];
  const join: HpsgPhraseRule<{ tokens: typeof tokens }> = {
    admission: "exhaustive" as const,
    id: "join",
    outside: () => mode === "eager" ? undefined : (a, b) => a !== x || b !== y,
    combine(_context, a, b) {
      if (a === x && b === y) { calls.push("xy"); return xy; }
      if (a === y && b === z) { calls.push("yz"); return yz; }
      if (a === xy && b === z) return first;
      if (a === x && b === yz) return second;
    }
  };
  const other: typeof join = { admission: "exhaustive" as const, id: "other", combine(_context, a, b) {
    if (a === x && b === yz) return rival;
  } };
  const result = parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "words", type: "dose-sign", match: (_context, i) =>
      leaves.filter(sign => sign.span.start === i) }],
    phraseRules: withRival ? [other, join] : [join]
  }, {}, { rule: join, apply() {}, resolve: () => false }, mode !== "inspect");
  return { calls, winner: result.best?.evidence[0].rule, signs: result.signs.map(s => s.evidence[0].rule) };
}

it("keeps the original evidence and slot order on partial recovery", () => {
  const normal = sample("eager"), deferred = sample("partial");
  expect(normal.winner).toBe("first");
  expect(deferred.winner).toEqual(normal.winner);
  expect(deferred.calls).toEqual(["yz", "xy", "yz"]);
  expect(deferred.signs).toEqual(normal.signs);
});
it("retains the higher score independently of recovery order", () => {
  expect(sample("partial", 1).winner).toBe("second");
  expect(sample("partial", 3).winner).toBe("first");
});
it("discharges deferred work only for a closed root in the selected consumer", () => {
  expect(sample("closed").calls).toEqual(["yz"]);
  expect(sample("open").calls).toEqual(["yz", "xy", "yz"]);
  expect(sample("inspect").calls).toEqual(["xy", "yz"]);
});
it("keeps the actual eye dose after a partially parsed instruction", () => {
  const { fhir, fhirNext } = parseSig("Rinse with clean water after use; Use 1 drop in each eye", { locale: "en" });
  expect(fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
  expect(fhirNext.step![0].component?.[0]?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
});

it("keeps first admission order when a stronger derivation inherits a weaker slot", () => {
  const normal = sample("eager", 1, true), deferred = sample("partial", 1, true);
  expect(normal.winner).toBe("second");
  expect(deferred.winner).toBe(normal.winner);
  expect(deferred.signs).toEqual(normal.signs);
});

// The first derivation of X Y Z can already have been used while
// processing W. Replacing its slot later must not erase that opportunity.
function extension(defer: boolean, wide = false) {
  const tokens = tokenize("a b c d e");
  const make = (start: number, end: number, value: number, rule: string, score = 1) =>
    lexicalSign({ type: "dose-sign", rule, tokens: tokens.slice(start, end), score,
      synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} } });
  const x = make(1, 2, 1, "x"), y = make(2, 3, 2, "y"), z = make(3, 4, 3, "z"), w = make(4, 5, 4, "w");
  const xy = make(1, 3, 5, "xy"), yz = make(2, 4, 6, "yz");
  const weak = make(1, 4, 7, "old"), strong = make(1, 4, 7, "new", 2);
  const prior = make(1, 5, 8, "prior"), later = make(1, 5, 8, "later");
  const join: HpsgPhraseRule<{ tokens: typeof tokens }> = {
    admission: "exhaustive" as const,
    id: "join",
    outside: () => defer ? (a, b) => a !== x || b !== y : undefined,
    combine(_context, a, b) {
      if (a === x && b === y) return xy;
      if (a === y && b === z) return yz;
      if (a === xy && b === z) return weak;
      if (a === x && b === yz) return strong;
      if (a === weak && b === w) return prior;
      if (a === strong && b === w) return later;
    }
  };
  const rules = [join];
  if (wide) for (let i = 0; i < 9; i++) {
    const other = make(1, 4, 10 + i, "other-" + i, 1);
    rules.push({ admission: "exhaustive" as const, id: "rule-" + i, combine(_context, a, b) {
      if (a === x && b === yz) return other;
    } });
  }
  const result = parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "words", type: "dose-sign", match: (_context, i) =>
      [x, y, z, w].filter(sign => sign.span.start === i) }],
    phraseRules: rules
  }, {}, { rule: join, apply() {}, resolve: () => false }, true);
  return [result.best, ...result.signs].map(sign => sign?.evidence[0].rule);
}

it("keeps a valid daughter use preceding a later replacement", () => {
  expect(extension(false)[0]).toBe("prior");
  expect(extension(true)).toEqual(extension(false));
});

it("restores a promoted meaning cell with all competing readings", () => {
  const eager = extension(false, true);
  expect(eager).toContain("other-8");
  expect(extension(true, true)).toEqual(eager);
});
