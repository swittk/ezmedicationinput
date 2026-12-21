import { nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import { expect, it } from "vitest";
import { EventTiming, RouteCode } from "../src/types";
import { tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { timeOfDayRule } from "../src/hpsg/rules/timing-rules";
import { configuredRouteCoveringSplit } from "../src/hpsg/rules/core-rules";
import { unificationDaughterPorts } from "../src/hpsg/unification";
import { EvidenceHistory, evidenceHistory, EventEvidenceIndex, TimingEvidenceIndex, evidenceAt, evidenceLength } from "../src/hpsg/evidence-history";
import { lexicalSign, type HpsgEvidence, type HpsgSign } from "../src/hpsg/signature";

function leaf(rule: string, when = false): HpsgSign {
  return lexicalSign({
    type: "schedule-sign", rule, tokens: tokenize("daily"),
    synsem: { head: when ? { schedule: { when: [EventTiming.Morning] } } : {}, valence: {}, cont: {} },
    scheduleFields: when ? ["when"] : undefined
  });
}
function joined(left: HpsgSign, right: HpsgSign, tail: HpsgEvidence[]): HpsgSign {
  const history = new EvidenceHistory(left, right, tail);
  return history.attach({ ...right, get evidence() { return history.read(); } });
}

it("retains every selected proof once in order across left and right histories", () => {
  const empty: HpsgEvidence[] = [];
  const timing = new TimingEvidenceIndex();
  const anchor = leaf("anchor", true);
  let left = anchor, right = anchor;
  const prefix = anchor.evidence.slice(), suffix = anchor.evidence.slice();
  for (let i = 0; i < 64; i++) {
    const next = leaf("local-" + i);
    const tail = { rule: "join-" + i, tokenIndices: [i] };
    left = joined(left, next, [tail]);
    right = joined(next, right, empty);
    prefix.push(...next.evidence, tail);
    suffix.unshift(...next.evidence);
    expect(evidenceLength(left)).toBe(prefix.length);
    expect(evidenceAt(left, prefix.length - 1)).toBe(tail);
    expect(evidenceAt(right, 0)).toBe(next.evidence[0]);
    expect(timing.read(left).when).toBe(timing.read(anchor).when);
  }
  expect(left.evidence).toEqual(prefix);
  expect(right.evidence).toEqual(suffix);
  const actual = left.evidence;
  expect(left.evidence).toBe(actual);
  for (let i = 0; i < prefix.length; i++) {
    expect(evidenceAt(left, i)).toBe(prefix[i]);
    expect(left.evidence[i]).toBe(prefix[i]);
  }
  expect(evidenceAt(left, prefix.length)).toBeUndefined();
  expect(evidenceAt(right, -1)).toBeUndefined();
});

it("keeps schedule contributions on both daughters and on the selecting mother", () => {
  const left = leaf("left"), right = leaf("right", true);
  const local: HpsgEvidence = { rule: "qualified", tokenIndices: [3, 5], scheduleFields: ["timeOfDay"] };
  const sign = joined(left, right, [local]);
  const timing = new TimingEvidenceIndex().read(sign);
  expect(timing.when?.has(0)).toBe(true);
  expect(timing.clock?.has(5)).toBe(true);
  expect(evidenceAt(sign, 0)).toBe(left.evidence[0]);
  expect(evidenceLength(sign)).toBe(left.evidence.length + right.evidence.length + 1);
  expect(sign.evidence).toEqual([...left.evidence, ...right.evidence, local]);
});

it("chooses the earliest licensed route prefix, suffix and lexical witness in that order", () => {
  const code = RouteCode["Oral route"];
  const tokens = tokenize("a b c d");
  function route(start: number, end: number, configured = false) {
    const sign = lexicalSign({ type: "route-sign", rule: "route", tokens: tokens.slice(start, end),
      synsem: { head: { route: { code } }, valence: {}, cont: {} } });
    sign.evidence[0].routeLexeme = code;
    if (configured) sign.evidence[0].configuredRoute = true;
    return sign;
  }
  const left = route(0, 2), right = route(2, 3);
  left.evidence.push(route(1, 2).evidence[0]);
  right.evidence.push(route(2, 4).evidence[0]);
  const first = route(0, 3, true), longer = route(0, 4, true), later = route(1, 3, true);
  const routes = new Map([[0, [longer, route(0, 3), first, route(0, 3, true)]], [1, [later]]]);
  expect(configuredRouteCoveringSplit(routes, left, right)).toBe(first);
  expect(configuredRouteCoveringSplit(routes, left, route(2, 4))).toBe(longer);
  expect(configuredRouteCoveringSplit(new Map([[1, [later]]]), left, right)).toBe(later);
  expect(configuredRouteCoveringSplit(new Map([[0, [longer]]]), left, route(2, 3))).toBeUndefined();
});

it("shares timing ownership across proof orders but keeps each witness and bridge field", () => {
  const local = leaf("local");
  const ports = unificationDaughterPorts({
    normalizeSiteText: text => text, isCompatibleRouteRefinement: () => false
  }, false, () => undefined);
  const terms = [1, 64, 5, 0, 63, 7].map(index => ({
    rule: "event", tokenIndices: [index], scheduleFields: ["when"]
  } as HpsgEvidence));
  const forward = terms.reduce((prior, term) => joined(prior, local, [term]), local);
  const reverse = joined(local, local, terms.slice().reverse().concat(terms[0]));
  const first = ports.left(forward), second = ports.left(reverse);
  expect(first).not.toBe(second);
  expect(ports.meaning!(first)).toBe(ports.meaning!(second));
  for (const field of ["timeOfDay", "duration"] as const) {
    const extra = joined(forward, local, [{ rule: field, tokenIndices: [5], scheduleFields: [field] }]);
    expect(ports.meaning!(ports.left(extra))).not.toBe(ports.meaning!(first));
  }
  expect(reverse.evidence[2]).toBe(terms[terms.length - 1]);
});

it("selects only the licensed start prefix for each Site end on a shared proof", () => {
  const tokens = tokenize("the left arm and the right leg");
  const index = new EventEvidenceIndex(tokens);
  const base = leaf("site");
  const evidence: HpsgEvidence[] = [[4, 6], [1, 2], [0, 2], [5, 6], [0, 6]].map(tokenIndices =>
    ({ rule: "site", lexicalCategory: "site", tokenIndices }));
  function selected(start: number, end: number) {
    const range = { start: tokens[start].sourceStart, end: tokens[end].sourceEnd };
    const support = index.read({ ...base, evidence, synsem: { ...base.synsem,
      valence: { site: { text: "site", range } } } }).selected;
    return tokens.filter(token => support?.has(token.index)).map(token => token.index);
  }
  expect(selected(0, 2)).toEqual([0, 2]);
  expect(selected(1, 2)).toEqual([0, 1, 2]);
  expect(selected(4, 6)).toEqual([0, 4, 6]);
  expect(selected(5, 6)).toEqual([0, 4, 5, 6]);
  expect(selected(4, 5)).toEqual([]);
});

it("keeps site endpoints correlated with their lexical tokens and connector positions", () => {
  const tokens = tokenize("the left arm and leg");
  const index = new EventEvidenceIndex(tokens);
  const sign = joined(leaf("left"), leaf("right"), [
    { rule: "site", lexicalCategory: "site", tokenIndices: [0, 2] },
    { rule: "site", lexicalCategory: "site", tokenIndices: [2] },
    { rule: "site", lexicalCategory: "site", tokenIndices: [4] },
    { rule: "connector", lexicalCategory: "connector", coordination: "conjunction", tokenIndices: [3] }
  ]);
  sign.synsem = { ...sign.synsem, valence: { site: { text: "left arm",
    range: { start: tokens[1].sourceStart, end: tokens[2].sourceEnd } } } };
  const value = index.read(sign);
  expect(tokens.map(t => value.sites?.has(t.index))).toEqual([true, false, true, false, true]);
  expect(tokens.map(t => value.selected?.has(t.index))).toEqual([true, false, true, false, false]);
  expect(tokens.map(t => value.conjunctions?.has(t.index))).toEqual([false, false, false, true, false]);
});

it("shares rebracketed arguments while retaining order, workflow position and later contributions", () => {
  const base = leaf("base");
  const item = (rule: string, lexicalCategory?: HpsgEvidence["lexicalCategory"]) =>
    ({ ...base, evidence: [{ rule, lexicalCategory, tokenIndices: [0] }] });
  const workflow = item("start", "workflow"), link = item("join", "connector");
  const a = item("a", "site"), b = item("b", "site"), step = item("structural");
  const join = (x: HpsgSign, y: HpsgSign) => joined(x, y, []);
  const port = nativeDaughterPorts().right;
  const prefix = join(workflow, link), suffix = join(a, b);
  const selected = port(join(join(prefix, step), suffix));
  expect(port(join(workflow, join(link, join(step, join(item("a", "site"), b)))))).toBe(selected);
  expect(port(join(join(workflow, step), join(link, suffix)))).not.toBe(selected);
  expect(port(join(join(prefix, step), join(b, a)))).not.toBe(selected);
  expect(port(join(join(prefix, step), join(a, a)))).not.toBe(selected);
  expect(port(join(join(prefix, item("hpsg.cx.utterance.ordered-administration-point")), suffix))).not.toBe(selected);
});

it("observes an evidence array shared by distinct completed signs once", () => {
  const proof: HpsgEvidence[] = Array.from({ length: 64 }, (_, i) => ({
    rule: "local-" + i, tokenIndices: [i]
  }));
  let visits = 0;
  const iterator = proof[Symbol.iterator];
  Object.defineProperty(proof, Symbol.iterator, {
    value() { visits++; return iterator.call(proof); }
  });
  const sample = leaf("sample");
  for (let i = 0; i < 32; i++) {
    const sign: HpsgSign = { ...sample, score: i, evidence: proof };
    const history = evidenceHistory(sign);
    expect(history.read()).toBe(proof);
    expect(evidenceAt(sign, 0)).toBe(proof[0]);
    expect(evidenceLength(sign)).toBe(64);
  }
  expect(visits).toBe(1);
  const fresh = proof.slice(), sign: HpsgSign = { ...sample, evidence: fresh };
  expect(evidenceHistory(sign).read()).toBe(fresh);
  expect(evidenceHistory(sign).read()).not.toBe(proof);
});

it("indexes overlapping timing intervals without rebuilding each ordinal", () => {
  class Visits extends TimingEvidenceIndex {
    count = 0;
    protected token(index: number) {
      this.count++;
      return super.token(index);
    }
  }
  const index = new Visits(), base = leaf("base");
  function clocks(...rows: number[][]) {
    return index.read({ ...base, evidence: rows.map(tokenIndices =>
      ({ rule: "clock", scheduleFields: ["timeOfDay"], tokenIndices })) }).clock!;
  }
  const ordinals = Array.from({ length: 64 }, (_, i) => i + 3);
  for (let i = 0; i < ordinals.length; i++) {
    const set = clocks(ordinals.slice(i));
    expect(set.has(ordinals[i] - 1)).toBe(false);
    expect(set.has(ordinals[i])).toBe(true);
    expect(set.has(66)).toBe(true);
  }
  expect(index.count).toBeLessThanOrEqual(ordinals.length);

  const all = clocks(ordinals);
  const split = [ordinals.slice(0, 28), ordinals.slice(29)];
  expect(clocks(...split).has(31)).toBe(false);
  expect(clocks(...split, [31])).toBe(all);
  expect(clocks(ordinals.slice(19), ordinals.slice(0, 35))).toBe(all);
  expect(clocks([3, 5, 5, 6]).has(4)).toBe(false);
  expect(clocks([3, 5, 4, 6])).toBe(clocks([3, 4, 5, 6]));
});

it("observes each clock connector once across overlapping lexical suffixes", () => {
  class Visits extends EventEvidenceIndex {
    count = 0;
    protected token(index: number) {
      this.count++;
      return super.token(index);
    }
  }
  const times = ["06:00", "08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00"];
  const text = times.join(" and ");
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  const index = new Visits(context.tokens), rule = timeOfDayRule();
  for (let i = 0; i < times.length; i++) {
    const sign = rule.match(context, 2 * i)[0];
    expect(sign.synsem.head.schedule?.timeOfDay).toEqual(times.slice(i).map(t => t + ":00"));
    const support = index.read(sign).conjunctions;
    const markers = times.slice(i + 1).map((_, j) => 2 * (i + j) + 1);
    expect(context.tokens.filter(t => support?.has(t.index)).map(t => t.index)).toEqual(markers);
    expect(sign.evidence.slice(1).map(e => e.tokenIndices)).toEqual(markers.map(j => [j]));
    expect(evidenceLength(sign)).toBe(1 + markers.length);
  }
  expect(index.count).toBe(times.length - 1);
});
