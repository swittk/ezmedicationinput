import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgChartContext, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it.each([
  ["operation", true], ["operand", true], ["operation", false], ["operand", false]
] as const)("exhausts sealed %s refusals while releasing a live outside request (closed root: %s)", (mode, closes) => {
  const tokens = tokenize("one two");
  const leaf = (start: number, end: number, value: number) => lexicalSign({ type: "dose-sign", rule: "source",
    tokens: tokens.slice(start, end), score: value,
    synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} } });
  const left = leaf(0, 1, 1), right = leaf(1, 2, 2), other = leaf(1, 2, 3);
  const root = leaf(0, 2, 4), events: string[] = [];
  const rule: HpsgPhraseRule<HpsgChartContext> = {
    id: "registered-live", admission: "exhaustive", left: "dose-sign", right: "dose-sign",
    outside: () => (a, b) => {
      if (a === left && b === other) { events.push("outside"); return false; }
      return true;
    },
    combine(_context, a, b) {
      if (a === left && b === other) { events.push("released"); return closes ? root : undefined; }
    }
  };
  const blocked: typeof rule = { id: "registered-excluded", admission: "exhaustive",
    left: "dose-sign", right: "dose-sign", combine() { throw new Error("permanent refusal constructed"); } };
  const open = () => true;
  // The blocked operation has two registered right daughters. The blocked
  // operand is just one of them on one rule. No source ever changes.
  const distinctRefusals = mode === "operation" ? 2 : 1;
  let denied = 0;
  function deny() {
    // Turn the pre-fix endlessly recycled occurrence into a finite failing regression.
    if (++denied > distinctRefusals) throw new Error("a permanent refusal was reissued without a source change");
    return false;
  }
  const closure: HpsgLexicalClosure<HpsgChartContext> = { rule, apply() {}, resolve: () => false,
    nativeDependencyCut: () => Object.assign(open, { sealed: { admits: open, end: () => tokens.length,
      admitsOperation: (op: object) => mode === "operation" && op === blocked ? deny() : true,
      admitsOperands: (_a: object, b: object) => mode === "operand" && b === right ? deny() : true
    } }) };
  const result = parseHpsgChart({ tokens }, { lexicalRules: [{ id: "source", type: "dose-sign",
    match: (_context, at) => at === 0 ? [left] : [right, other] }],
    phraseRules: mode === "operation" ? [blocked, rule] : [rule] }, { bestOnly: true }, closure, true);
  if (closes) expect(result.best).toBe(root);
  else expect(result.best).not.toBe(root);
  expect(denied).toBe(distinctRefusals);
  expect(events).toEqual(["outside", "released"]);
});
