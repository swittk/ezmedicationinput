import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it.each(["owner", "argument"])("visits each live selected pair once across a change of %s", role => {
  for (const upgradeFirst of [true, false]) {
    const tokens = tokenize("one two");
    type Rule = HpsgPhraseRule<{ tokens: typeof tokens }>;
    const make = (type: HpsgSign["type"], start: number, end: number, value: number, score = 1) =>
      lexicalSign({ type, tokens: tokens.slice(start, end), rule: "test.seed", score,
        synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
    const a = make("site-sign", 0, 2, 1), b = make("site-sign", 0, 2, 2);
    const better = make("site-sign", 0, 2, 1, 5), trigger = make("method-sign", 0, 1, 3);
    const points = [4, 5, 6].map(value => make("connector-sign", 1, 2, value));
    const terms = [{}, {}, {}], low = {}, high = {};
    const point = (s: HpsgSign) => terms[s.synsem.head.dose!.value! - 4];
    const site = (s: HpsgSign) => s.score === 5 ? high : low;
    const relation = () => ({ left: () => 1, right: () => 1, admits: () => true });
    // The first point queues an alternative proof of the original port.
    // The second withdraws the original during its own selected turn.
    // The third arrives before the queued proof becomes active.
    const upgrade: Rule = {
      admission: "selected", id: "promote", left: trigger.type, right: points[0].type,
      selectedDaughters: () => [points[0].span], daughterRelation: relation,
      daughterPorts: () => ({ left: () => low, right: point }),
      combine: (_, _left, right) => right === points[0] ? b : right === points[1] ? better : undefined
    };
    const owner = role === "owner", pairs: number[] = [];
    const read: Rule = {
      admission: "selected", id: "read", left: owner ? a.type : points[0].type,
      right: owner ? points[0].type : a.type, selectedDaughters: () => [owner ? points[0].span : a.span],
      daughterRelation: relation,
      daughterPorts: () => owner ? { left: site, right: point } : { left: point, right: site },
      combine(_, left, right) {
        const source = owner ? left : right, target = owner ? right : left;
        const value = target.synsem.head.dose!.value! + (source.score === 5 ? 10 : 0);
        pairs.push(value);
        return make("clause-sign", 0, 2, value, 6);
      }
    };
    const rows = [upgradeFirst ? [trigger, a] : [a, trigger], points];
    const { signs } = parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "seed", type: "sign", match: (_, i) => rows[i] }],
      phraseRules: [read, upgrade]
    }, {}, undefined, true);
    expect(pairs).toEqual([4, 5, 6, 14, 15, 16]);
    expect(signs.filter(s => s.type === "clause-sign")).toHaveLength(6);
  }
});

it("keeps an unserved selected binding when both witnesses retire before meeting", () => {
  const tokens = tokenize("one two");
  type Rule = HpsgPhraseRule<{ tokens: typeof tokens }>;
  const make = (type: HpsgSign["type"], value: number, start = 0, end = 2, score = 1) =>
    lexicalSign({ type, tokens: tokens.slice(start, end), rule: "test.seed", score,
      synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
  const site = make("site-sign", 1), otherSite = make("site-sign", 2);
  const point = make("connector-sign", 3), otherPoint = make("connector-sign", 4);
  const x = make("method-sign", 5, 0, 1), y = make("method-sign", 6, 0, 1);
  const dose = make("dose-sign", 7, 1, 2);
  const low = {}, high = {};
  const port = (s: HpsgSign) => s.score === 5 ? high : low;
  const relation = () => ({ left: () => 1, right: () => 1, admits: () => true });
  // Site has subscribed, but only its queued alternative can meet the
  // first point. That point also retires before the alternative's turn.
  const rows = [[site, x, point, y, otherSite, otherPoint], [dose]];
  const upgrade: Rule = {
    id: "upgrade", admission: "join", left: x.type, right: dose.type,
    daughterPorts: () => ({ left: s => s === x ? low : high, right: () => low }),
    daughterRelation: relation,
    combine: (_, trigger) => trigger === x ? make(site.type, 1, 0, 2, 5) : make(point.type, 3, 0, 2, 5)
  };
  const read: Rule = {
    id: "read", admission: "selected", left: site.type, right: point.type,
    selectedDaughters: () => [point.span], daughterRelation: relation,
    daughterPorts: () => ({ left: port, right: port }),
    combine: (_, left, right) => make("clause-sign", 10 * left.score + right.score, 0, 2, 8)
  };
  const { signs } = parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "seed", type: "sign", match: (_, i) => rows[i] }],
    phraseRules: [read, upgrade]
  }, {}, undefined, true);
  const results = signs.filter(s => s.type === "clause-sign").map(s => s.synsem.head.dose!.value!);
  expect(results.sort((a, b) => a - b)).toEqual([11, 15, 51, 55]);
});
