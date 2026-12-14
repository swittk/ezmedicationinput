
import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse, toFhirR5Dosages, formatSig, nextDueDosesDetailed, calculateTotalUnits, FhirPeriodUnit } from "../src/index";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
describe("Selected replacement positions in the following phase", () => {
  it.each([
    { id: "M15-original", source: "Take 1 tablet every Monday Wednesday and Friday 30 minutes before or 1 hour after breakfast for 2 weeks, then increase only the before-breakfast dose to 2 tablets for 2 weeks, then take 3 tablets at the same times for 2 weeks.", orderedAt: "2027-01-04T00:00:00Z", from: "2027-02-01T00:00:00Z", days: 14, beforeDates: [1,3,5,8,10,12], afterDates: [1,3,5,8,10,12], month: "02", totalBefore: 18, totalAfter: 18, evening: false },
    { id: "M15-Tuesday", source: "Take 1 tablet every Monday Wednesday and Friday 30 minutes before or 1 hour after breakfast for 2 weeks, then increase only the before-breakfast dose to 2 tablets every Tuesday for 2 weeks, then take 3 tablets at the same times for 2 weeks.", orderedAt: "2027-01-04T00:00:00Z", from: "2027-02-01T00:00:00Z", days: 14, beforeDates: [2,9], afterDates: [1,3,5,8,10,12], month: "02", totalBefore: 6, totalAfter: 18, evening: false }
  ])("$id keeps its selected treatment positions", row => {
    const { id, source } = row;
    const parsed = parseSig(source);
    const course = parsed.meta.canonical.course!;
    const inputs = [course, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
    const first = course.stages[0].administrations;
    const branch = (before: boolean) => first.find(member => member.schedule?.recurrence?.anchors?.indexOf(before ? EventTiming["Before Breakfast"] : EventTiming["After Breakfast"])! >= 0)?.choice;
    const attempt = (call: () => unknown): unknown => { try { return call(); } catch (error) { return { error: String(error) }; } };
    const observations = inputs.map(input => ({
      text: ["en", "th"].map(locale => formatSig(input, "long", { locale, realizationMode: "normalized" })),
      choices: [true, false].map(before => {
        const choice = branch(before);
        const options = { orderedAt: row.orderedAt, from: row.from, timeZone: "UTC",
          eventClock: { CM: "08:00", ACM: "08:00", PCM: "08:00" }, limit: row.evening ? 2 : 6,
          alternativeChoices: choice ? { [choice.groupId]: choice.branchId } : {} };
        return { due: attempt(() => nextDueDosesDetailed(input, options).map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value])),
          units: attempt(() => calculateTotalUnits({ dosage: input, ...options, durationValue: row.days, durationUnit: FhirPeriodUnit.Day }).totalUnits) };
      })
    }));
    expect(course.stages).toHaveLength(3);
    expect(branch(true)).toBeDefined();
    expect(branch(false)).toBeDefined();
    for (const result of observations) for (const [index, before] of [true, false].entries()) {
      const dates = before ? row.beforeDates : row.afterDates;
      const due = dates.map(date => ["2027-" + row.month + "-" + (date < 10 ? "0" : "") + date + "T" + (before ? "07:30" : "09:00") + ":00+00:00", 3]);
      if (row.evening) due.push(["2027-01-16T20:00:00+00:00", 3]);
      expect(result.choices[index].due).toEqual(due);
      expect(result.choices[index].units).toBe(before ? row.totalBefore : row.totalAfter);
    }
    for (const result of observations) {
      const daysEn = row.id === "M15-Tuesday" ? "Tuesday" : "Monday, Wednesday and Friday";
      const daysTh = row.id === "M15-Tuesday" ? "วันอังคาร" : "วันจันทร์, วันพุธ และ วันศุกร์";
      expect(result.text[0]).toContain("Take 3 tablets orally 30 minutes before breakfast on " + daysEn);
      expect(result.text[1]).toContain("รับประทานครั้งละ 3 เม็ด ก่อนอาหารเช้า 30 นาที ใน" + daysTh);
    }
    for (const input of inputs) {
      const members = importCanonicalCourse(input).stages[2].administrations;
      expect(members.filter(member => member.choice).map(member => member.choice?.branchId).sort())
        .toEqual(first.filter(member => member.choice).map(member => member.choice?.branchId).sort());
      if (row.evening) expect(members.find(member => !member.choice)?.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    }
  });
});

import { selectedReplacementPositions } from "../src/hpsg/utterance";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgEventSelection } from "../src/hpsg/event-constituents";
import type { HpsgUtteranceMember } from "../src/hpsg/utterance-model";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { AdviceArgumentRole, AdviceForce, EventTiming, type AdviceArgument, type AdviceFrame, FhirDayOfWeek } from "../src/types";

describe("Selected replacement Calendar ownership", () => {
  function positions(mode: "own" | "ellipsis" | "foreign" | "missing-calendar" | "missing-action" | "missing-amount" | "retained" | "missing-sibling") {
    const source = "Take 1 tablet before or after breakfast on Monday Wednesday Friday; then increase only the before-breakfast dose to 2 tablets every Tuesday.";
    const tokens = tokenize(source);
    const context: HpsgClauseContext = { tokens, state: new ParserState(source, tokens), limit: tokens.length,
      dateSpans: [], clinicalCache: {}, deps: nativeUnificationContext({
        sourceText: (start: number, end: number) => source.slice(start, end)
      } as HpsgClauseContext["deps"]) };
    const week = [FhirDayOfWeek.Monday, FhirDayOfWeek.Wednesday, FhirDayOfWeek.Friday], tuesday = [FhirDayOfWeek.Tuesday];
    const eventRange = { start: 14, end: 38 };
    const groupId = "event-choice-14-38";
    const choices = [{ groupId, branchId: "branch-1" }, { groupId, branchId: "branch-2" }];
    const argument: AdviceArgument = { role: AdviceArgumentRole.Amount, text: "2 tablets",
      span: { start: 113, end: 122 }, normalized: "tab", quantity: { value: 2, unit: "tab" } };
    const action: AdviceFrame = { predicate: { lemma: "take", semanticClass: "administration" },
      force: AdviceForce.Instruction, span: { start: 71, end: source.length }, sourceText: source.slice(71), args: [argument] };
    const other: AdviceFrame = { predicate: { lemma: "call", semanticClass: "contact" },
      force: AdviceForce.Instruction, span: { start: 0, end: 4 }, sourceText: "Call", args: [] };
    const calendar = { sourceRange: { start: 123, end: source.length - 1 }, value: { dayOfWeek: tuesday },
      ...(mode === "ellipsis" ? {} : { owner: mode === "foreign" ? other : action,
        selectedScope: "administration" as const }) };
    const prior = (index: number): HpsgUtteranceMember => {
      const when = [index ? EventTiming["After Breakfast"] : EventTiming["Before Breakfast"]];
      const event: HpsgEventSelection = { kind: "relation-coordination", start: 3, end: 7, source: eventRange,
        sourceText: source.slice(eventRange.start, eventRange.end), coordination: "disjunction",
        daughters: [{ start: 3, end: 7, relation: index ? "after" : "before", connector: index ? "after" : "before",
          timing: when[0], nominal: { start: 6, end: 7, kind: "event", lead: "breakfast", specificity: 1 } }],
        representation: "schedule", timing: { schedule: { when }, arguments: [],
          instruction: { text: index ? "after breakfast" : "before breakfast" } } };
      return { phase: 0, sourceRange: { start: 0, end: 65 }, choice: choices[index],
        synsem: { head: { dose: { value: 1, unit: "tab" }, schedule: { when, dayOfWeek: week } },
          valence: {}, cont: { eventSelections: [event] } } };
    };
    const before = prior(0), after = prior(1);
    const replacement: HpsgUtteranceMember = { phase: 1, sourceRange: { start: 71, end: source.length },
      choice: choices[0], ...(mode === "retained" ? { authored: false as const } : {}),
      synsem: { head: { dose: mode === "missing-amount" ? undefined : { value: 2, unit: "tab",
        ...(mode === "missing-action" || mode === "ellipsis" ? {} : { actionBinding: { frame: action, argument } }) },
        schedule: { when: [EventTiming["Before Breakfast"]], dayOfWeek: tuesday } },
        valence: { instructionActions: mode === "ellipsis" ? undefined : [action],
          temporal: { doseRanges: mode === "missing-amount" ? [] : [argument.span!], constraints: mode === "missing-calendar" ? [] : [calendar] } }, cont: {} } };
    const retained: HpsgUtteranceMember = { ...after, phase: 1, authored: false };
    const members = [before, after, replacement, retained];
    return selectedReplacementPositions(members, [0, 1], mode === "missing-sibling" ? [2] : [2, 3], context);
  }

  it.each(["own", "ellipsis"] as const)("keeps the %s weekday and the other branch in one complete alternative group", mode => {
    const selected = positions(mode).options;
    expect(selected?.members.map(member => [member.choice?.groupId, member.choice?.branchId,
      member.synsem.head.schedule?.dayOfWeek])).toEqual([
      ["event-choice-14-38", "branch-1", ["tue"]],
      ["event-choice-14-38", "branch-2", ["mon", "wed", "fri"]]
    ]);
  });

  it.each(["foreign", "missing-calendar", "missing-action", "missing-amount", "retained", "missing-sibling"] as const)(
    "leaves the reference unresolved for %s Calendar ownership", mode => {
      expect(positions(mode).options).toBeUndefined();
    });
});
