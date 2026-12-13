import { describe, expect, it } from "vitest";
import { eventAlternativeScheduleProjections } from "../src/regimen/coordination-scope";
import type { CanonicalScheduleExpr } from "../src/types";
import {
  parseSigAsync, lintSig, FhirPeriodUnit, AdviceArgumentRole, getMedicationLexerLocalePack, registerMedicationLexerLocalePack,
  parseSig, importCanonicalCourse, nextDueDosesDetailed, calculateTotalUnits,
  toFhirR5Dosages, formatSig, projectCanonicalCourse, evaluateMedicationCondition
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("independent positions beside a measured event choice", () => {
  it.each(["native", "r5", "r6"] as const)("retains bedtime without a meal offset in %s", view => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime");
    const input = view === "native" ? parsed.meta.canonical.course!
      : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(3);
    const base = members.find(member => !member.choice)!;
    expect(base.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(base.schedule?.recurrence?.offset).toBeUndefined();
    const alternatives = members.filter(member => member.choice);
    expect(alternatives.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
    expect(alternatives.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
    for (const [index, time] of ["07:30", "09:00"].entries()) {
      const choice = alternatives[index].choice!;
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", eventClock: { CM: "08:00", HS: "22:00" }, limit: 2,
        alternativeChoices: { [choice.groupId]: choice.branchId }
      };
      expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual([
        "2027-01-01T" + time + ":00+00:00", "2027-01-01T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("bedtime");
    expect(JSON.stringify(input)).toBe(saved);
  });
});


describe("finite allowances beside an event choice", () => {
  it.each([
    { source: "Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime for 3 doses", unit: "tab",
      doses: [{ site: undefined, value: 1 }], total: 3 },
    { source: "Instill 1 drop in the left eye and 2 drops in the right eye 30 minutes before or 60 minutes after breakfast at bedtime for 3 doses", unit: "drop",
      doses: [{ site: "1290031003", value: 1 }, { site: "1290032005", value: 2 }], total: 9 }
  ])("shares the finite allowance for $source", ({ source, unit, doses, total }) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const saved = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(3 * doses.length);
      const alternatives = members.filter(member => member.choice);
      for (const [index, time] of ["07:30", "09:00"].entries()) {
        const choice = alternatives.find(member => member.choice?.branchId === "branch-" + (index + 1))!.choice!;
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00", HS: "22:00" }, limit: 10,
          alternativeChoices: { [choice.groupId]: choice.branchId }
        };
        const expected = ["2027-01-01T" + time + ":00+00:00", "2027-01-01T22:00:00+00:00", "2027-01-02T" + time + ":00+00:00"]
          .flatMap(time => doses.map(dose => ({ time, site: dose.site, amounts: [{ value: dose.value, unit }] })));
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time,
          site: dose.administration.target?.coding?.find(code => code.system === "http://snomed.info/sct")?.code,
          amounts: dose.administration.amounts?.map(amount => ({ value: amount.quantity?.value, unit: amount.quantity?.unit }))
        }))).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: "d" }))
          .toMatchObject({ totalUnits: total, unit });
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});


describe("independent advice around a selected conditional hold", () => {
  it.each(["native", "r5", "r6"] as const)("retains the later swallowing direction on both choices in %s", view => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast. Hold the before-breakfast dose if systolic BP is over 100. Swallow whole.");
    const native = parsed.meta.canonical.course!, projected = projectCanonicalCourse(native);
    const input = view === "native" ? native : view === "r5" ? fresh(projected.fhir) : fresh(projected.fhirNext);
    const saved = JSON.stringify(input), course = importCanonicalCourse(input);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members.map(member => Boolean(member.predicate))).toEqual([true, false]);
    for (const [index, member] of members.entries()) {
      expect(member.additionalInstructions?.some(row => row.text === "Swallow whole")).toBe(true);
      expect(member.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "swallow")).toBe(true);
      const single = { kind: "course" as const, stages: [{ administrations: [member] }] };
      expect(formatSig(single, "long", { locale: "en", realizationMode: "normalized" })).toContain("Swallow whole");
      expect(formatSig(single, "long", { locale: "th", realizationMode: "normalized" })).toContain("กลืนทั้งเม็ด");
      const choice = member.choice!;
      for (const sbp of [100, 101]) {
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2,
          alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { sbp })
        };
        const allowed = index === 1 || sbp === 100;
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: allowed ? 1 : 0, unit: "tab" });
        if (allowed) expect(nextDueDosesDetailed(input, options).map(dose => dose.time))
          .toEqual([1, 2].map(day => "2027-01-0" + day + "T" + (index ? "09:00" : "07:30") + ":00+00:00"));
        else expect(nextDueDosesDetailed(input, options)).toEqual([]);
      }
    }
    expect(members[1].syntax?.instructionGraph?.actions.some(action =>
      action.predicate.semanticClass === "withhold-administration")).toBe(false);
    expect(JSON.stringify(input)).toBe(saved);
  });
});

describe("a timing reference after a finite phase", () => {
  it.each([
    { timing: "30 minutes before or 1 hour after breakfast", alternatives: 2 },
    { timing: "30 minutes before breakfast", alternatives: 1 }
  ])("inherits $timing with the successor amount and duration", ({ timing, alternatives }) => {
    const parsed = parseSig("Take 1 tablet " + timing + " for 7 days, then take 2 tablets at the same times");
    const native = parsed.meta.canonical.course!, projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.map(stage => stage.administrations.length)).toEqual([alternatives, alternatives]);
      const first = course.stages[0].administrations, second = course.stages[1].administrations;
      expect(second.every(member => member.amounts[0].quantity?.value === 2)).toBe(true);
      expect(second.every(member => !member.schedule?.recurrence?.courseLength)).toBe(true);
      expect(course.stages[1].end).toBeUndefined();
      for (const [index, member] of first.entries()) {
        const choice = member.choice, clock = index ? "09:00" : "07:30";
        expect(second[index].choice).toEqual(choice);
        expect(second[index].schedule?.recurrence?.anchors).toEqual(member.schedule?.recurrence?.anchors);
        expect(second[index].schedule?.recurrence?.offset).toEqual(member.schedule?.recurrence?.offset);
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 10,
          ...(choice ? { alternativeChoices: { [choice.groupId]: choice.branchId } } : {})
        };
        const due = nextDueDosesDetailed(input, options);
        expect(due.map(dose => ({ time: dose.time, quantity: dose.administration.amounts[0].quantity?.value })))
          .toEqual(Array.from({ length: 10 }, (_, day) => ({
            time: "2027-01-" + String(day + 1).padStart(2, "0") + "T" + clock + ":00+00:00",
            quantity: day < 7 ? 1 : 2
          })));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 10, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 13, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});

it.each([{ words: "daily", frequency: 1 }, { words: "twice daily", frequency: 2 }])(
  "keeps $words authoritative when referencing a preceding event choice", ({ words, frequency }) => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast for 7 days, then take 2 tablets " + words + " at the same times");
    const native = parsed.meta.canonical.course!, projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const first = course.stages[0].administrations, second = course.stages[1].administrations;
      expect(second).toHaveLength(frequency === 1 ? 2 : 1);
      expect(second.every(member => member.schedule?.recurrence?.frequency === frequency)).toBe(true);
      expect(second.every(member => member.amounts[0].quantity?.value === 2)).toBe(true);
      for (const [index, member] of first.entries()) {
        const choice = member.choice!, clock = index ? "09:00" : "07:30";
        if (frequency === 1) expect(second[index].choice).toEqual(choice);
        else {
          expect(second[0].choice).toBeUndefined();
          expect(second[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        }
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00" }, limit: frequency + 1,
          alternativeChoices: { [choice.groupId]: choice.branchId },
          config: { frequencyDefaults: { byCode: { BID: ["09:00", "17:00"] } } }
        };
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time))
          .toEqual((frequency === 1 ? [clock] : ["09:00", "17:00"])
            .map(value => "2027-01-08T" + value + ":00+00:00")
            .concat("2027-01-09T" + (frequency === 1 ? clock : "09:00") + ":00+00:00"));
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

it.each(["native", "r5", "r6"] as const)(
  "retains a shared conditional follow-up on the alternative without the hold in %s", view => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.");
    const native = parsed.meta.canonical.course!, projected = projectCanonicalCourse(native);
    const input = view === "native" ? native : view === "r5" ? fresh(projected.fhir) : fresh(projected.fhirNext);
    const saved = JSON.stringify(input), members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members.map(member => Boolean(member.predicate))).toEqual([true, false]);
    for (const member of members) {
      const graph = member.syntax?.instructionGraph!;
      const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
      expect(call).toBeGreaterThanOrEqual(0);
      expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: call, text: expect.stringMatching(/systolic BP is over 100/u)
      }));
      const single = { kind: "course" as const, stages: [{ administrations: [member] }] };
      const en = formatSig(single, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("call the clinic");
      expect(en.match(/\bcall\b/giu)).toHaveLength(1);
      const guard = "(?:if|when)[^.;]*(?:systolic\\s+(?:BP|blood pressure)|SBP)[^.;]*(?:over|above|>)\\s*100(?!\\d|[.,]\\d)";
      expect(en).toMatch(new RegExp("(?:" + guard + "[^.;]*call the clinic|call the clinic[^.;]*" + guard + ")", "iu"));
      expect(en).toMatch(/(?:^|[.;]\s*)(?:then\s+)?swallow whole(?=[.;]|$)/iu);
    }
    expect(JSON.stringify(input)).toBe(saved);
  });


describe("ordinary phase ellipsis shares the eligible predecessor anchor transfer", () => {
  it.each([
    { timing: "30 minutes before or 1 hour after breakfast", tail: "daily", choices: 2, clocks: ["07:30", "09:00"], supply: 13 },
    { timing: "30 minutes before breakfast", tail: "daily", choices: 1, clocks: ["07:30"], supply: 13 },
    { timing: "30 minutes before or 1 hour after breakfast", tail: "twice daily", choices: 1, clocks: ["09:00", "17:00"], supply: 19 },
    { timing: "30 minutes before or 1 hour after breakfast", tail: "daily at bedtime", choices: 1, clocks: ["22:00"], supply: 13 }
  ])("keeps the successor's $tail and the eligible $timing antecedent", ({ timing, tail, choices, clocks, supply }) => {
    const source = "Take 1 tablet " + timing + " for 7 days, then take 2 tablets " + tail;
    const parsed = parseSig(source), parsedBefore = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const first = course.stages[0].administrations, second = course.stages[1].administrations;
      expect(second).toHaveLength(choices);
      expect(second.every(member => member.amounts[0].quantity?.value === 2 && member.amounts[0].quantity?.unit === "tab")).toBe(true);
      expect(second.every(member => !member.schedule?.recurrence?.courseLength)).toBe(true);
      expect(course.stages[1].end).toBeUndefined();
      if (tail === "daily") {
        expect(second.map(member => member.schedule?.recurrence?.frequency)).toEqual(Array(choices).fill(1));
        expect(second.map(member => member.schedule?.recurrence?.anchors))
          .toEqual(first.map(member => member.schedule?.recurrence?.anchors));
        expect(second.map(member => member.schedule?.recurrence?.offset))
          .toEqual(first.map(member => member.schedule?.recurrence?.offset));
        expect(second.map(member => member.choice)).toEqual(first.map(member => member.choice));
      } else {
        expect(second[0].choice).toBeUndefined();
        expect(second[0].schedule?.recurrence?.offset).toBeUndefined();
        expect(second[0].schedule?.recurrence?.anchors ?? []).toEqual(tail === "daily at bedtime" ? ["HS"] : []);
        expect(second[0].schedule?.recurrence?.frequency).toBe(tail === "twice daily" ? 2 : 1);
      }
      const donorAnchors = timing.includes(" or ") ? [["ACM"], ["PCM"]] : [["ACM"]];
      expect.soft(first).toHaveLength(donorAnchors.length);
      expect.soft(first.map(member => member.schedule?.recurrence?.anchors)).toEqual(donorAnchors);
      expect.soft(first.map(member => member.schedule?.recurrence?.offset))
        .toEqual(timing.includes(" or ") ? [30, 60] : [30]);
      if (timing.includes(" or ")) {
        expect.soft(first.every(member => Boolean(member.choice?.groupId && member.choice.branchId))).toBe(true);
        expect.soft(new Set(first.map(member => member.choice?.groupId)).size).toBe(1);
        expect.soft(new Set(first.map(member => member.choice?.branchId)).size).toBe(2);
      } else expect.soft(first[0]?.choice).toBeUndefined();
      for (const [index, member] of first.entries()) {
        const choice = member.choice;
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z", timeZone: "UTC",
          eventClock: { CM: "08:00", HS: "22:00" },
          config: { frequencyDefaults: { byCode: { BID: ["09:00", "17:00"] } } },
          ...(choice ? { alternativeChoices: { [choice.groupId]: choice.branchId } } : {})
        };
        const selectedClocks = tail === "daily" ? [clocks[index]] : clocks;
        const due = nextDueDosesDetailed(input, { ...options, limit: selectedClocks.length });
        expect(due.map(dose => dose.time)).toEqual(selectedClocks.map(clock => "2027-01-08T" + clock + ":00+00:00"));
        expect(due.every(dose => dose.administration.amounts[0].quantity?.value === 2)).toBe(true);
        expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-01T00:00:00Z", durationValue: 10, durationUnit: "d" }))
          .toMatchObject({ totalUnits: supply, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
});


describe("withholding actions retain their selected administration owners", () => {
  const base = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner. ";
  it.each([
    { tail: "Hold the before-breakfast dose if systolic BP is over 100. Swallow whole.",
      held: ["ACM"] },
    { tail: "If systolic BP is over 100, hold the before-breakfast dose and omit the before-dinner dose. Swallow whole.",
      held: ["ACM", "ACV"] },
    { tail: "If systolic BP is over 100, hold the before-breakfast dose and omit the after-dinner dose. Swallow whole.",
      held: ["ACM", "PCV"] }
  ])("keeps independent directions and each hold on its selected option: $tail", ({ tail, held }) => {
    const parsed = parseSig(base + tail), native = parsed.meta.canonical.course!;
    const projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      for (const member of members) {
        const anchors = member.schedule?.recurrence?.anchors ?? [];
        const selected = anchors.some(anchor => held.includes(anchor));
        expect(Boolean(member.predicate)).toBe(selected);
        expect(member.amounts).toHaveLength(1);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.additionalInstructions?.some(row => row.text === "Swallow whole")).toBe(true);
        const graph = member.syntax?.instructionGraph;
        expect(graph?.actions.some(action => action.predicate.lemma === "swallow")).toBe(true);
        const holds = graph?.actions.filter(action => action.predicate.semanticClass === "withhold-administration") ?? [];
        expect(holds).toHaveLength(selected ? 1 : 0);
        if (selected) {
          const expected = anchors.includes("ACM") ? "before-breakfast"
            : anchors.includes("ACV") ? "before-dinner" : "after-dinner";
          expect(holds[0].args.map(arg => arg.text).join(" ")).toContain(expected);
        }
        const single = { kind: "course" as const, stages: [{ administrations: [member] }] };
        expect(formatSig(single, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/swallow whole/i);
        expect(formatSig(single, "long", { locale: "th", realizationMode: "normalized" })).toContain("กลืนทั้งเม็ด");
      }
      const positions = {
        "branch-1": [{ anchor: "ACM", time: "07:30" }, { anchor: "ACV", time: "17:30" }],
        "branch-2": [{ anchor: "PCM", time: "09:00" }, { anchor: "PCV", time: "19:00" }]
      };
      for (const [branchId, expectedPositions] of Object.entries(positions)) {
        const choices = members.filter(member => member.choice?.branchId === branchId);
        expect(choices.flatMap(member => member.schedule?.recurrence?.anchors ?? []).sort())
          .toEqual(expectedPositions.map(position => position.anchor).sort());
        const choice = choices[0].choice!;
        for (const sbp of [100, 101]) {
          const options = {
            orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
            timeZone: "UTC", eventClock: { CM: "08:00", CV: "18:00" }, limit: 4,
            alternativeChoices: { [choice.groupId]: branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { sbp })
          };
          const allowed = expectedPositions.filter(position => sbp === 100 || !held.includes(position.anchor));
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
            .toMatchObject({ totalUnits: allowed.length, unit: "tab" });
          const expectedTimes = [1, 2, 3, 4].flatMap(day => allowed.map(position =>
            "2027-01-0" + day + "T" + position.time + ":00+00:00")).slice(0, 4);
          expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual(expectedTimes);
        }
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("retains a bounded negative reference as advice without an indefinite dose predicate", () => {
    const source = "Take 1 tablet every evening. If dizzy, do not take it in the evening for 2 days";
    const parsed = parseSig(source), native = parsed.meta.canonical.course!;
    const projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(member.amounts).toHaveLength(1);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toEqual(["EVE"]);
      expect(member.predicate).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.some(action => action.polarity === "negate" &&
        action.args.some(arg => arg.role === "duration" && arg.quantity?.value === 2 && arg.quantity.unit === "d")))
        .toBe(true);
      expect(graph?.relations?.some(relation => relation.kind === "if" && relation.condition?.text === "dizzy")).toBe(true);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toContain("If dizzy, do not take it in the evening for 2 days");
      expect(thai).toMatch(/ถ้าเวียนศีรษะ\s*ห้ามรับประทานยานี้เป็นเวลา 2\s*วัน\s*ตอนเย็น/u);
      let evaluated = false;
      const due = nextDueDosesDetailed(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
        eventClock: { EVE: "18:00" }, limit: 2, evaluateCondition: () => { evaluated = true; return false; }
      });
      expect(due.map(dose => dose.time)).toEqual(["2027-01-04T18:00:00+00:00", "2027-01-05T18:00:00+00:00"]);
      expect(evaluated).toBe(false);
      expect(JSON.stringify(input)).toBe(saved);
    }
    const unbounded = parseSig("Take 1 tablet every evening. If dizzy, do not take it in the evening");
    expect(unbounded.meta.canonical.course!.stages[0].administrations[0].predicate)
      .toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
  });

  it("keeps an unbounded sibling hold executable beside bounded advice", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. If dizzy, hold the before-breakfast dose for 2 days and hold the after-breakfast dose.";
    const parsed = parseSig(source), native = parsed.meta.canonical.course!;
    const projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(2);
      const before = members.find(member => member.schedule?.recurrence?.anchors?.includes("ACM"))!;
      const after = members.find(member => member.schedule?.recurrence?.anchors?.includes("PCM"))!;
      expect(before.predicate).toBeUndefined();
      expect(after.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
      expect(before.syntax?.instructionGraph?.actions.some(action => action.args.some(argument =>
        argument.role === "duration" && argument.quantity?.value === 2 && argument.quantity.unit === "d"))).toBe(true);
      const single = { kind: "course" as const, stages: [{ administrations: [before] }] };
      expect(formatSig(single, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/for 2 days/);
      expect(formatSig(single, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/2\s*(?:วัน|days)/);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

});


describe("FULL6206779878 ADD continuation retains one event choice", () => {
  it.each(["native", "r5", "r6"] as const)("continues the selected breakfast branch while adding bedtime in %s", view => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast for 7 days then add 1 tablet at bedtime for 7 days";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const input = view === "native" ? parsed.meta.canonical.course!
      : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = JSON.stringify(input), course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(2);
    const first = course.stages[0].administrations, next = course.stages[1].administrations;
    expect(first).toHaveLength(2);
    expect(next).toHaveLength(3);
    expect(next.filter(member => member.choice).map(member => member.choice))
      .toEqual(first.map(member => member.choice));
    expect(next.filter(member => member.choice).map(member => member.schedule?.recurrence?.anchors))
      .toEqual([["ACM"], ["PCM"]]);
    expect(next.filter(member => member.choice).map(member => member.schedule?.recurrence?.offset))
      .toEqual([30, 60]);
    const added = next.find(member => !member.choice)!;
    expect(added.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(added.schedule?.recurrence?.offset).toBeUndefined();
    expect([...first, ...next].every(member => member.amounts[0].quantity?.value === 1 &&
      member.amounts[0].quantity?.unit === "tab")).toBe(true);
    for (const [index, clock] of ["07:30", "09:00"].entries()) {
      const choice = first[index].choice!;
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
        timeZone: "UTC", eventClock: { CM: "08:00", HS: "22:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId }, limit: 2
      };
      expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual([
        "2027-01-08T" + clock + ":00+00:00", "2027-01-08T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-01T00:00:00Z",
        durationValue: 14, durationUnit: "d" })).toMatchObject({ totalUnits: 21, unit: "tab" });
      expect(nextDueDosesDetailed(input, { ...options, from: "2027-01-15T00:00:00Z" })).toEqual([]);
    }
    for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text).toContain(locale === "en" ? "bedtime" : "ก่อนนอน");
      expect(text).toContain(locale === "en" ? "before breakfast" : "ก่อนอาหารเช้า");
      expect(text).toContain(locale === "en" ? "after breakfast" : "หลังอาหารเช้า");
    }
    expect(course.instruction).toBe(source);
    expect(JSON.stringify(input)).toBe(saved);
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


function expectDayTwoChoice(heading: string, options: string[], locale: string) {
  const finite = locale === "en"
    ? /(?:the next day|\b(?:on )?day 2(?: only)?[:.,]|\bdays 2[–-]2\b)/iu
    : /(?:วัน(?:ถัดไป|รุ่งขึ้น)|เฉพาะวันที่\s*2|วันที่\s*2\s*เท่านั้น|วันที่\s*2[–-]2)/u;
  expect(options).toHaveLength(2);
  expect(finite.test(heading) || options.every(option => finite.test(option))).toBe(true);
  expect([heading, ...options].join(" ")).not.toMatch(locale === "en"
    ? /\b(?:onward|every day|daily)\b/iu : /เป็นต้นไป|ทุกวัน/u);
}

describe("next-day selected event option counts", () => {
  it.each([
    { name: "three configured meals", eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" },
      branches: [["07:30", "11:30", "17:30"], ["07:00", "11:00", "17:00"]], total: 3 },
    { name: "two configured meals", eventClock: { CM: "08:00", CV: "18:00" },
      branches: [["07:30", "17:30"], ["07:00", "17:00"]], total: 2 }
  ])("keeps generic meal choices on the selected next day for $name", fixture => {
    const source = "Take 1 tablet the next day 30 minutes or 1 hour before meals";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const native = parsed.meta.canonical.course!, projection = projectCanonicalCourse(native);
    for (const input of [native, fresh(projection.fhir), fresh(projection.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["AC"], ["AC"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", eventClock: fixture.eventClock, limit: 8 };
      expect(() => nextDueDosesDetailed(input, query)).toThrow(/Choose one branch/);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toThrow(/Choose one branch/);
      for (const [index, member] of members.entries()) {
        const choice = member.choice!;
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(input, selected).map(dose => dose.time)).toEqual(
          fixture.branches[index].map(clock => "2027-01-02T" + clock + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 3, durationUnit: "d" }))
          .toMatchObject({ totalUnits: fixture.total, unit: "tab" });
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      }
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale, realizationMode: "normalized" });
        const [heading, choice] = text.split(locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ");
        expect(choice).toBeDefined();
        const options = choice.split(/\.\s/u, 1)[0].split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u)
          .map(option => option.split(/;\s*(?:original directions|ข้อความเดิม):/iu, 1)[0]);
        expectDayTwoChoice(heading, options, locale);
        expect(options[0]).toMatch(locale === "en" ? /30 minutes before meals/ : /ก่อนอาหาร 30 นาที/);
        expect(options[1]).toMatch(locale === "en" ? /1 hour before meals/ : /ก่อนอาหาร 1 ชั่วโมง/);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
  const fixtures = [
    { source: "Take 1 tablet the next day 30 minutes before or 1 hour after breakfast and dinner",
      branches: [["07:30", "17:30"], ["09:00", "19:00"]], total: 2, choices: 2 },
    { source: "Take 1 tablet the next day 30 minutes before or 1 hour after breakfast",
      branches: [["07:30"], ["09:00"]], total: 1, choices: 2 },
    { source: "Take 1 tablet the next day before breakfast and dinner",
      branches: [["08:00", "18:00"]], total: 2, choices: 0 },
    { source: "Take 1 tablet the next day",
      branches: [["00:00"]], total: 1, choices: 0 },
    { source: "Take 1 tablet the next day 30 minutes before or 1 hour after breakfast at bedtime",
      branches: [["07:30", "22:00"], ["09:00", "22:00"]], total: 2, choices: 2 }
  ];
  it.each(fixtures)("executes every selected next-day position once: $source", fixture => {
    const parsed = parseSig(fixture.source), native = parsed.meta.canonical.course!;
    const projection = projectCanonicalCourse(native);
    for (const input of [native, fresh(projection.fhir), fresh(projection.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const choices = course.stages.flatMap(stage => stage.administrations).map(member => member.choice).filter(Boolean);
      const unique = choices.filter((value, index) => choices.findIndex(other =>
        other!.groupId === value!.groupId && other!.branchId === value!.branchId) === index);
      expect(unique).toHaveLength(fixture.choices);
      for (const [index, expected] of fixture.branches.entries()) {
        const choice = unique[index];
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" }, limit: 6,
          frequencyDefaults: { byFrequency: { "freq:1/d": ["00:00"] } },
          ...(choice ? { alternativeChoices: { [choice.groupId]: choice.branchId } } : {})
        };
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual(
          expected.map(clock => "2027-01-02T" + clock + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: "d" }))
          .toMatchObject({ totalUnits: fixture.total, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source);
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).not.toBe("");
      if (fixture.source.endsWith("at bedtime")) for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const english = locale === "en";
        // Projected rows may append the unverified source. It cannot
        // supply a missing administration in the live preview.
        const text = (english ? preview.split("; original directions:")[0] : preview)
          .replace(english ? /^Current: /u : /^ปัจจุบัน: /u, "");
        expect(text).toMatch(english ? /^On the next day \(day 2 only\):/u : /^ในวันถัดไป \(เฉพาะวันที่ 2\):/u);
        const [bedtime, choices] = text.split(english ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ");
        expect(bedtime).toContain(english ? "Take 1 tablet orally at bedtime" : "รับประทานครั้งละ 1 เม็ด ก่อนนอน");
        expect(text.match(english ? /bedtime/gu : /ก่อนนอน/gu)).toHaveLength(1);
        const options = choices.split(english ? " or " : " หรือ ");
        expect(options).toHaveLength(2);
        expect(options[0]).toContain(english ? "30 minutes before breakfast" : "ก่อนอาหารเช้า 30 นาที");
        expect(options[1]).toContain(english ? "1 hour after breakfast" : "หลังอาหารเช้า 1 ชั่วโมง");
        for (const branch of [bedtime, ...options])
          expect(branch).toContain(english ? "once only for 1 day" : "ครั้งเดียว เป็นเวลา 1 วัน");
      }
      if (fixture === fixtures[0]) for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(locale === "en" ? /\bfor 2 doses\b/giu : /จำนวน 2 ครั้ง/gu)?.length)
          .toBeGreaterThanOrEqual(2);
        const choicePrefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
        expect.soft(text).toContain(choicePrefix);
        // Direct R6 can separately disclose original directions after the current choice sentence.
        const renderedOptions = (text.split(choicePrefix)[1] ?? "").split(/\.\s/u, 1)[0]
          .split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
        expect.soft(renderedOptions).toHaveLength(2);
        expect.soft(renderedOptions[0]).toMatch(locale === "en"
          ? /(?<![\d.])30 minutes before breakfast\s+and\s+(?:(?<![\d.])30 minutes before\s+)?dinner/iu
          : /ก่อนอาหารเช้า\s*30\s*นาที\s*และ\s*ก่อนอาหารเย็น\s*30\s*นาที/u);
        expect.soft(renderedOptions[1]).toMatch(locale === "en"
          ? /(?<![\d.])1 hour after breakfast\s+and\s+(?:(?<![\d.])1 hour after\s+)?dinner/iu
          : /หลังอาหารเช้า\s*1\s*ชั่วโมง\s*และ\s*หลังอาหารเย็น\s*1\s*ชั่วโมง/u);
        expectDayTwoChoice(text.split(choicePrefix)[0], renderedOptions, locale);
        for (const option of renderedOptions) {
          expect.soft(option.match(locale === "en" ? /\b\d+(?:\.\d+)?\s+tablets?\b/giu : /\d+(?:\.\d+)?\s*เม็ด/gu))
            .toEqual([locale === "en" ? "1 tablet" : "1 เม็ด"]);
          expect.soft(option.match(locale === "en" ? /\bfor 2 doses\b/giu : /จำนวน 2 ครั้ง/gu) ?? [])
            .toHaveLength(1);
          expect.soft(option).toMatch(locale === "en" ? /breakfast.*dinner/iu : /อาหารเช้า.*อาหารเย็น/u);
        }
        expect(text).not.toMatch(locale === "en" ? /\bdaily\b/iu : /วันละ/u);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("initial clock before selected event alternatives", () => {
  it.each([
    { source: "Take 1 tablet at 6 am then take 2 tablets 30 minutes before or 1 hour after breakfast",
      times: ["07:30", "09:00"] },
    { source: "Take 1 tablet at 6 am then take 2 tablets 30 minutes before breakfast", times: ["07:30"] }
  ])("completes the initial clock and starts the successor: $source", fixture => {
    const native = parseSig(fixture.source).meta.canonical.course!, projection = projectCanonicalCourse(native);
    for (const input of [native, fresh(projection.fhir), fresh(projection.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.count).toBe(1);
      const choices = course.stages.flatMap(stage => stage.administrations).map(member => member.choice).filter(Boolean);
      for (const [index, clock] of fixture.times.entries()) {
        const choice = choices[index];
        const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 4,
          alternativeChoices: choice ? { [choice.groupId]: choice.branchId } : {} };
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time,
          quantity: dose.administration.amounts?.[0].quantity.value,
          unit: dose.administration.amounts?.[0].quantity.unit
        }))).toEqual([
          { time: "2027-01-01T06:00:00+00:00", quantity: 1, unit: "tab" },
          ...["2027-01-01", "2027-01-02", "2027-01-03"].map(day => ({
            time: day + "T" + clock + ":00+00:00", quantity: 2, unit: "tab"
          }))
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 7, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("inherited event choices retain local finite allowances", () => {
  it.each([
    { tail: "daily", count: undefined, days: [2, 3, 4, 5, 6, 7] },
    { tail: "at the same times for 3 doses", count: 3, days: [2, 3, 4, 5] }
  ])("keeps the successor's own limit for $tail", ({ tail, count, days }) => {
    const source = "Take 1 tablet the next day 30 minutes before or 1 hour after breakfast, then take 2 tablets " + tail;
    const parsed = parseSig(source), native = parsed.meta.canonical.course!;
    for (const input of [native, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages[0].administrations.map(member => member.schedule?.recurrence?.count)).toEqual([1, 1]);
      expect(course.stages[1].administrations.map(member => member.schedule?.recurrence?.count)).toEqual([count, count]);
      expect(course.stages[1].administrations.map(member => member.choice))
        .toEqual(course.stages[0].administrations.map(member => member.choice));
      for (const [index, clock] of ["07:30", "09:00"].entries()) {
        const choice = course.stages[0].administrations[index].choice!;
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          eventClock: { CM: "08:00" }, limit: 6,
          alternativeChoices: { [choice.groupId]: choice.branchId }
        };
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual(
          days.map(day => "2027-01-" + String(day).padStart(2, "0") + "T" + clock + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 5, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 7, unit: "tab" });
        // January 6 and 7 contribute only to the daily continuation.
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }))
          .toMatchObject({ totalUnits: count === 3 ? 7 : 11, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([false, true])("keeps a counted option's allowance independent of its order: %s", countedFirst => {
    const counted: NonNullable<CanonicalScheduleExpr["eventAlternatives"]>[number] = { when: ["PCM"], offset: 60, count: 1 };
    const uncounted: NonNullable<CanonicalScheduleExpr["eventAlternatives"]>[number] = { when: ["ACM"], offset: 30 };
    const schedule: CanonicalScheduleExpr = {
      timeOfDay: ["22:00"], count: 3,
      eventAlternatives: countedFirst ? [counted, uncounted] : [uncounted, counted]
    };
    const before = JSON.stringify(schedule);
    const projections = eventAlternativeScheduleProjections(schedule, "counted-event-choice")!;
    const own = projections.find(projection => projection.schedule.when?.[0] === "PCM")!.schedule;
    expect(own.count).toBe(1);
    expect(own.sharedCount).toBeUndefined();
    const shared = projections.find(projection => projection.schedule.when?.[0] === "ACM")!.schedule;
    expect(shared.sharedCount?.count).toBe(3);
    const base = projections.find(projection => projection.alternativeIndex === undefined)!.schedule;
    expect(base.timeOfDay).toEqual(["22:00"]);
    expect(base.when).toBeUndefined();
    expect(base.offset).toBeUndefined();
    expect(base.offsetMin).toBeUndefined();
    expect(base.offsetMax).toBeUndefined();
    expect(shared.sharedCount).toEqual(base.sharedCount);
    expect(JSON.stringify(schedule)).toBe(before);
  });
});

describe("FULL6207856110 suffix clock coordination", () => {
  it.each([
    { connector: "หรือ", alternative: true, hours: ["08", "20"] },
    { connector: "หรือ", alternative: true, hours: ["08", "14", "20"] },
    { connector: "และ", alternative: false, hours: ["08", "20"] }
  ])(
    "retains the selected $connector relation between complete Thai whole-hour clocks $hours", ({ connector, alternative, hours }) => {
      const source = "รับประทาน 1 เม็ด เวลา " + hours.map(hour => Number(hour) + " นาฬิกา").join(" " + connector + " ");
      const parsed = parseSig(source), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const saved = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(alternative ? hours.length : 1);
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
        if (alternative) {
          expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual(hours.map(hour => [hour + ":00:00"]));
          expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
          expect(new Set(members.map(member => member.choice?.branchId)).size).toBe(hours.length);
          expect(() => nextDueDosesDetailed(input, query)).toThrow(/Choose one branch/);
          for (const [index, member] of members.entries()) {
            const choice = member.choice!;
            const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
            expect(nextDueDosesDetailed(input, selected).map(dose => dose.time)).toEqual(
              ["01", "02"].map(day => "2027-01-" + day + "T" + hours[index] + ":00:00+00:00"));
            expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 4, durationUnit: "d" }))
              .toMatchObject({ totalUnits: 4, unit: "tab" });
          }
        } else {
          expect(members[0].choice).toBeUndefined();
          expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
          expect(nextDueDosesDetailed(input, query).map(dose => dose.time))
            .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 8, unit: "tab" });
        }
        for (const member of members) expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        for (const locale of ["en", "th"]) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toMatch(locale === "en" ? /8:00 am.*8:00 pm/ : /08:00.*20:00/);
          if (hours.length === 3) expect(text).toMatch(locale === "en" ? /8:00 am.*2:00 pm.*8:00 pm/ : /08:00.*14:00.*20:00/);
          if (alternative) expect(text).toMatch(locale === "en" ? /Choose one:/ : /เลือกอย่างใดอย่างหนึ่ง:/);
          if (!alternative) expect.soft(text).not.toMatch(/Choose one:|เลือกอย่างใดอย่างหนึ่ง:/iu);
          if (!alternative) expect.soft(text).not.toMatch(locale === "en" ? /\bor\b/iu : /หรือ/u);
        if (!alternative) expect(text).toMatch(locale === "en"
          ? /\b8:00 am(?:,\s*|\s+and\s+)8:00 pm\b/iu
          : /(?:^|[^\d])08:00(?:,\s*|\s*และ\s*)20:00(?!\d)/u);
        }
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(saved);
      }
      expect(JSON.stringify(parsed)).toBe(original);
    });
});


describe("bare pair targets over mutually exclusive event positions", () => {
  const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner. Hold both doses if dizzy.";
  it.each(["native", "r5", "r6"] as const)("withholds both positions of each selected option in %s", view => {
    const parsed = parseSig(source), native = parsed.meta.canonical.course!;
    const projected = projectCanonicalCourse(native);
    const input = view === "native" ? native : view === "r5" ? fresh(projected.fhir) : fresh(projected.fhirNext);
    const saved = JSON.stringify(input), members = importCanonicalCourse(input).stages[0].administrations;
    expect(parsed.warnings.some(warning => warning.includes("Unresolved medication-condition target"))).toBe(false);
    expect(members).toHaveLength(2);
    expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM", "ACV"], ["PCM", "PCV"]]);
    for (const member of members) {
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({
        kind: "not", condition: { kind: "state", name: "dizzy", expected: true,
          finding: { system: "http://snomed.info/sct", code: "404640003" } }
      });
    }
    for (const [index, times] of [["07:30", "17:30"], ["09:00", "19:00"]].entries()) {
      const choice = members[index].choice!;
      expect(choice.branchId).toBe("branch-" + (index + 1));
      for (const dizzy of [false, true]) {
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00", CV: "18:00" }, limit: 4,
          alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy })
        };
        const expected = dizzy ? [] : [1, 2].flatMap(day => times.map(time =>
          "2027-01-0" + day + "T" + time + ":00+00:00"));
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: dizzy ? 0 : 2, unit: "tab" });
      }
    }
    expect(JSON.stringify(input)).toBe(saved);
  });

  it("keeps a bare pair unresolved when each option also includes an independent bedtime dose", () => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at bedtime. Hold both doses if dizzy.");
    expect(parsed.warnings).toContain("Unresolved medication-condition target: confirm which administration the instruction refers to.");
    const native = parsed.meta.canonical.course!, projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = JSON.stringify(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(3);
      expect(members.map(member => member.schedule?.recurrence?.anchors))
        .toEqual([["HS"], ["ACM", "ACV"], ["PCM", "PCV"]]);
      expect(members.every(member => member.predicate === undefined)).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/hold both doses[^.]*if[^.]*dizzy/iu);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});

describe("selected conditional hold dependency", () => {
  it.each(["native", "r5", "r6"] as const)(
    "retains a sequenced call guard without conditioning independent swallowing in %s", view => {
      const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. " +
        "Hold the before-breakfast dose if dizzy; then call your doctor. Swallow whole.";
      const parsed = parseSig(source), native = parsed.meta.canonical.course!;
      const input = view === "native" ? native : view === "r5"
        ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
      const saved = JSON.stringify(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
      expect(members.map(member => Boolean(member.predicate))).toEqual([true, false]);
      const after = members[1], graph = after.syntax!.instructionGraph!;
      const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
      const swallow = graph.actions.findIndex(action => action.predicate.lemma === "swallow");
      expect(call).toBeGreaterThanOrEqual(0);
      expect(swallow).toBeGreaterThanOrEqual(0);
      expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: call, condition: expect.objectContaining({ text: "dizzy" })
      }));
      expect(graph.relations?.some(relation => relation.kind === "if" && relation.toActionIndex === swallow)).toBe(false);
      const single = { kind: "course" as const, stages: [{ administrations: [after] }] };
      const en = formatSig(single, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(en).toMatch(/if dizzy,\s*call your doctor[.;]\s*(?:then\s+)?swallow whole\b/u);
      expect(en).not.toContain("hold the before-breakfast");
      expect(JSON.stringify(input)).toBe(saved);
    });
});


describe("FULL621116 projected pair opportunity ownership", () => {
  const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime. " +
    "Skip the after-breakfast dose on Mondays. Hold both doses on Fridays.";
  it.each(["native", "r5", "r6"] as const)(
    "counts independent bedtime once in every selected event option in %s", view => {
      const parsed = parseSig(source), original = JSON.stringify(parsed);
      const input = view === "native" ? parsed.meta.canonical.course!
        : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(parsed.warnings).not.toContain(
        "Unresolved medication-condition target: confirm which administration the instruction refers to.");
      expect(members).toHaveLength(3);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["HS"], ["ACM"], ["PCM"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([undefined, 30, 60]);
      expect(members.map(member => member.schedule?.recurrence?.dayOfWeek)).toEqual([
        ["mon", "tue", "wed", "thu", "sat", "sun"],
        ["mon", "tue", "wed", "thu", "sat", "sun"],
        ["tue", "wed", "thu", "sat", "sun"]
      ]);
      expect(members[0].choice).toBeUndefined();
      expect(members[1].choice?.groupId).toBe(members[2].choice?.groupId);
      expect(members.slice(1).map(member => member.choice?.branchId)).toEqual(["branch-1", "branch-2"]);
      for (const member of members) {
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        expect(member.predicate).toBeUndefined();
      }
      for (const [index, time] of ["07:30", "09:00"].entries()) {
        const choice = members[index + 1].choice!, total = index === 0 ? 12 : 11;
        const query = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00", HS: "22:00" }, limit: total,
          alternativeChoices: { [choice.groupId]: choice.branchId }
        };
        // Friday 1 Jan is omitted in both options. Monday 4 Jan retains
        // bedtime while only the after-breakfast option omits its meal dose.
        const expected = [2, 3, 4, 5, 6, 7].flatMap(day =>
          (index === 1 && day === 4 ? ["22:00"] : [time, "22:00"]).map(clock =>
            "2027-01-0" + day + "T" + clock + ":00+00:00"));
        expect(nextDueDosesDetailed(input, query).map(dose => dose.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
          .toMatchObject({ totalUnits: total, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
      expect(JSON.stringify(parsed)).toBe(original);
    });
});


describe("FULL621167 concurrent timing directions", () => {
  it.each(["native", "r5", "r6"] as const)(
    "retains independent swallowing outside the held concurrent timing in %s", view => {
      for (const dependent of [false, true]) {
        const source = "Take 1 tablet before breakfast and dinner. " + (dependent
          ? "Hold the before-breakfast dose if dizzy; then call your doctor. Swallow whole."
          : "Hold the before-breakfast dose if systolic BP is over 100. Swallow whole.");
        const parsed = parseSig(source), before = JSON.stringify(parsed);
        const input = view === "native" ? parsed.meta.canonical.course! : view === "r5"
          ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
        const saved = JSON.stringify(input), members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(2);
        const dinner = members.find(member => member.schedule?.recurrence?.anchors?.[0] === "ACV")!;
        const breakfast = members.find(member => member.schedule?.recurrence?.anchors?.[0] === "ACM")!;
        expect(dinner.predicate).toBeUndefined();
        expect(breakfast.predicate).toBeDefined();
        for (const member of members) {
          expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(member.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "swallow")).toBe(true);
          expect(member.additionalInstructions?.some(row => row.text === "Swallow whole")).toBe(true);
          const single = { kind: "course" as const, stages: [{ administrations: [member] }] };
          expect(formatSig(single, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("swallow whole");
          expect(formatSig(single, "long", { locale: "th", realizationMode: "normalized" })).toContain("กลืนทั้งเม็ด");
        }
        expect(dinner.syntax?.instructionGraph?.actions.some(action =>
          action.predicate.semanticClass === "withhold-administration" || action.predicate.lemma === "call")).toBe(false);
        if (dependent) expect(breakfast.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "call")).toBe(true);
        for (const state of [
          { sbp: 100, dizzy: false }, { sbp: 101, dizzy: true },
          { sbp: 101, dizzy: false }, { sbp: 100, dizzy: true }
        ]) {
          const held = dependent ? state.dizzy : state.sbp > 100;
          const options = {
            orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
            eventClock: { CM: "08:00", CV: "18:00" }, limit: 2,
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, state)
          };
          expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual(held
            ? ["2027-01-01T18:00:00+00:00", "2027-01-02T18:00:00+00:00"]
            : ["2027-01-01T08:00:00+00:00", "2027-01-01T18:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: "d" }))
            .toMatchObject({ totalUnits: held ? 3 : 6, unit: "tab" });
        }
        expect(JSON.stringify(input)).toBe(saved);
        expect(JSON.stringify(parsed)).toBe(before);
      }
    });
});


describe("FULL621209 selected target and option contracts", () => {
  const views = (source: string) => {
    const parsed = parseSig(source);
    return { parsed, inputs: [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)] };
  };
  const dayQuery = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-18T00:00:00Z",
    timeZone: "UTC", limit: 2 };

  it.each([
    "Hold the dose on Mondays for 2 weeks",
    "On Mondays, hold the dose for 2 weeks"
  ])("keeps the bounded weekday hold as complete advice: %s", instruction => {
    const source = "Take 1 tablet daily. " + instruction;
    const { parsed, inputs } = views(source), savedParse = JSON.stringify(parsed);
    for (const input of inputs) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(members[0].predicate).toBeUndefined();
      expect(nextDueDosesDetailed(input, dayQuery).map(dose => dose.time)).toEqual([
        "2027-01-18T09:00:00+00:00", "2027-01-19T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...dayQuery, from: "2027-01-01T00:00:00Z",
        durationValue: 21, durationUnit: "d" })).toMatchObject({ totalUnits: 21, unit: "tab" });
      const actions = members[0].syntax?.instructionGraph?.actions ?? [];
      expect(actions.some(action => action.args.some(argument =>
        argument.role === "duration" && argument.quantity?.value === 2 && argument.quantity.unit === "wk"))).toBe(true);
      const hold = actions.find(action => action.predicate.semanticClass === "withhold-administration");
      expect(hold?.args).toContainEqual(expect.objectContaining({
        role: "duration", quantity: { value: 2, unit: "wk" }
      }));
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(locale === "en" ? "Monday" : "จันทร์");
        expect(text).toMatch(locale === "en" ? /2 weeks/i : /2\s*สัปดาห์/);
        expect(text).toMatch(locale === "en" ? /hold the dose for 2 weeks on Mondays/i : /งดการให้ยา[^.]*2\s*สัปดาห์[^.]*จันทร์/u);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(savedParse);
  });

  it("keeps an unbounded weekday hold executable", () => {
    const source = "Take 1 tablet daily. Hold the dose on Mondays";
    const { parsed, inputs } = views(source), savedParse = JSON.stringify(parsed);
    for (const input of inputs) {
      const saved = JSON.stringify(input);
      expect(nextDueDosesDetailed(input, dayQuery).map(dose => dose.time)).toEqual([
        "2027-01-19T09:00:00+00:00", "2027-01-20T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...dayQuery, from: "2027-01-01T00:00:00Z",
        durationValue: 21, durationUnit: "d" })).toMatchObject({ totalUnits: 18, unit: "tab" });
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(savedParse);
  });

  it.each([
    { target: 30, exact: false, matches: true },
    { target: 45, exact: false, matches: true },
    { target: 60, exact: false, matches: false },
    { target: 30, exact: true, matches: true }
  ])("binds only an included lower-bound event target: $target / exact=$exact", fixture => {
    const source = "Take 1 tablet " + (fixture.exact ? "" : "at least ") +
      "45 minutes before breakfast. Hold the dose at least " + fixture.target + " minutes before breakfast if dizzy.";
    const { parsed, inputs } = views(source), savedParse = JSON.stringify(parsed);
    for (const input of inputs) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(members[0].schedule?.recurrence).toMatchObject(fixture.exact
        ? { anchors: ["ACM"], offset: 45 } : { anchors: ["ACM"], offsetMin: 45 });
      if (fixture.matches) {
        expect(members[0].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
        expect(evaluateMedicationCondition(members[0].predicate!, { dizzy: false })).toBe(true);
        expect(evaluateMedicationCondition(members[0].predicate!, { dizzy: true })).toBe(false);
      } else expect(members[0].predicate).toBeUndefined();
      if (fixture.exact) for (const dizzy of [false, true]) {
        const query = { ...dayQuery, from: "2027-01-01T00:00:00Z", eventClock: { CM: "08:00" },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy }) };
        expect(nextDueDosesDetailed(input, query).map(dose => dose.time)).toEqual(dizzy ? [] : [
          "2027-01-01T07:15:00+00:00", "2027-01-02T07:15:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: dizzy ? 0 : 2, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(savedParse);
  });

  it("keeps a delayed eye target in its donor's selected event choice", () => {
    const source = "Apply 1 drop right eye 30 minutes before or 1 hour after breakfast, wait 5 minutes, then left eye";
    const { parsed, inputs } = views(source), savedParse = JSON.stringify(parsed);
    for (const input of inputs) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(4);
      expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
      expect(members.every(member => member.choice !== undefined)).toBe(true);
      for (const [index, clocks] of [["07:30", "07:35"], ["09:00", "09:05"]].entries()) {
        const selected = members.filter(member => member.choice?.branchId === "branch-" + (index + 1));
        expect(selected).toHaveLength(2);
        expect(selected.map(member => member.target?.coding?.[0]?.code)).toEqual(["1290032005", "1290031003"]);
        expect(selected.every(member => member.amounts[0].quantity?.value === 1 &&
          member.amounts[0].quantity?.unit === "drop")).toBe(true);
        const choice = selected[0].choice!;
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 4,
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(input, query).map(dose => dose.time)).toEqual(
          ["01", "02"].flatMap(day => clocks.map(clock => "2027-01-" + day + "T" + clock + ":00+00:00")));
        expect(nextDueDosesDetailed(input, query).map(dose => ({
          time: dose.time, eye: dose.administration.target?.coding?.[0]?.code,
          amount: dose.administration.amounts?.[0].quantity
        }))).toMatchObject(["01", "02"].flatMap(day => clocks.map((clock, position) => ({
          time: "2027-01-" + day + "T" + clock + ":00+00:00",
          eye: position === 0 ? "1290032005" : "1290031003", amount: { value: 1, unit: "drop" }
        }))));
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 4, unit: "drop" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(savedParse);
  });

  it("renders each event option with only its own timing and the shared exclusion", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast, except Mondays";
    const { parsed, inputs } = views(source), savedParse = JSON.stringify(parsed);
    expect(parsed.items).toHaveLength(2);
    for (const [index, item] of parsed.items.entries()) {
      for (const [style, text] of [["short", item.shortText], ["long", item.longText], ["FHIR", item.fhir.text!]] as const) {
        expect(text).toMatch(style === "short" ? /(?<![\d.,/])\b1\s*tab(?:let)?\b/iu : /(?<![\d.,/])\b1\s+tablet\b/iu);
        expect(text).not.toMatch(/\bor\b/);
        expect(text).toMatch(/mon/i);
        expect(text).toMatch(/\bexcept Mondays?\b/i);
        expect(text).toContain(index === 0 ? "30 minutes before breakfast" : "1 hour after breakfast");
        expect(text).not.toContain(index === 0 ? "after breakfast" : "before breakfast");
      }
      expect(item.longText).toContain(index === 0 ? "before breakfast" : "after breakfast");
      expect(item.longText).not.toContain(index === 0 ? "after breakfast" : "before breakfast");
    }
    for (const input of inputs) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      for (const [index, clock] of ["07:30", "09:00"].entries()) {
        const choice = members[index].choice!;
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-04T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2,
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(input, query).map(dose => dose.time)).toEqual([
          "2027-01-05T" + clock + ":00+00:00", "2027-01-06T" + clock + ":00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, from: "2027-01-01T00:00:00Z",
          durationValue: 7, durationUnit: "d" })).toMatchObject({ totalUnits: 6, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(savedParse);
  });
});


describe("FULL621260 selected bound and option ownership", () => {
  it.each(["native", "r5", "r6"] as const)(
    "does not duplicate a conditional call onto a concurrent position within one option in %s", view => {
      const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner. " +
        "Hold the before-breakfast dose if dizzy; then call your doctor. Swallow whole.";
      const parsed = parseSig(source), original = JSON.stringify(parsed);
      const input = view === "native" ? parsed.meta.canonical.course! : view === "r5"
        ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(3);
      const dinner = members.find(member => member.schedule?.recurrence?.anchors?.[0] === "ACV")!;
      const breakfast = members.find(member => member.schedule?.recurrence?.anchors?.[0] === "ACM")!;
      const after = members.find(member => member.schedule?.recurrence?.anchors?.[0] === "PCM")!;
      expect(dinner.choice).toEqual(breakfast.choice);
      expect(after.choice?.groupId).toBe(breakfast.choice?.groupId);
      expect(after.choice?.branchId).not.toBe(breakfast.choice?.branchId);
      expect(dinner.predicate).toBeUndefined();
      expect(after.predicate).toBeUndefined();
      expect(breakfast.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
      expect(dinner.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["swallow"]);
      for (const member of members) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const graph = member.syntax!.instructionGraph!;
        const swallow = graph.actions.findIndex(action => action.predicate.lemma === "swallow");
        expect(swallow).toBeGreaterThanOrEqual(0);
        expect(graph.relations?.some(relation => relation.kind === "if" && relation.toActionIndex === swallow) ?? false).toBe(false);
        if (member !== dinner) {
          const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
          expect(call).toBeGreaterThanOrEqual(0);
          if (member === after) expect(graph.relations).toContainEqual(expect.objectContaining({
            kind: "if", toActionIndex: call, condition: expect.objectContaining({ text: "dizzy" })
          }));
          if (member === breakfast) {
            const hold = graph.actions.findIndex(action => action.predicate.semanticClass === "withhold-administration");
            const dizzyTargets = (graph.relations ?? []).filter(relation =>
              relation.kind === "if" && relation.condition?.text === "dizzy").map(relation => relation.toActionIndex);
            const callFollowsHold = hold >= 0 && graph.relations?.some(relation =>
              relation.kind === "then" && relation.fromActionIndex === hold && relation.toActionIndex === call);
            expect(dizzyTargets.includes(call) || dizzyTargets.includes(hold) && callFollowsHold).toBe(true);
          }
        }
      }
      for (const [option, clocks] of [[breakfast, ["07:30", "17:30"]], [after, ["09:00", "19:00"]]] as const) {
        for (const dizzy of [false, true]) {
          const held = option === breakfast && dizzy, choice = option.choice!;
          const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
            timeZone: "UTC", eventClock: { CM: "08:00", CV: "18:00" }, limit: 2,
            alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { dizzy }) };
          expect(nextDueDosesDetailed(input, query).map(dose => dose.time)).toEqual(held
            ? ["2027-01-01T17:30:00+00:00", "2027-01-02T17:30:00+00:00"]
            : clocks.map(clock => "2027-01-01T" + clock + ":00+00:00"));
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
            .toMatchObject({ totalUnits: held ? 3 : 6, unit: "tab" });
        }
      }
      const dinnerOnly = { kind: "course" as const, stages: [{ administrations: [dinner] }] };
      expect(formatSig(dinnerOnly, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/call/iu);
      expect(formatSig(dinnerOnly, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("โทรติดต่อ");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
      expect(JSON.stringify(parsed)).toBe(original);
    });

  it.each([
    { minutes: 30, exact: false, matches: true },
    { minutes: 60, exact: false, matches: false },
    { minutes: 30, exact: true, matches: true }
  ])("binds only an included upper-bound event target: $minutes / exact=$exact", fixture => {
    const source = "Take 1 tablet " + (fixture.exact ? "" : "at most ") + fixture.minutes +
      " minutes before breakfast. If dizzy, hold the dose at most 45 minutes before breakfast.";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject(fixture.exact
        ? { anchors: ["ACM"], offset: fixture.minutes } : { anchors: ["ACM"], offsetMax: fixture.minutes });
      if (fixture.matches) {
        expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
        expect(evaluateMedicationCondition(member.predicate!, { dizzy: false })).toBe(true);
        expect(evaluateMedicationCondition(member.predicate!, { dizzy: true })).toBe(false);
      } else expect(member.predicate).toBeUndefined();
      for (const dizzy of [false, true]) {
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy }) };
        if (fixture.exact) {
          expect(nextDueDosesDetailed(input, query).map(dose => dose.time)).toEqual(dizzy ? [] : [
            "2027-01-01T07:30:00+00:00", "2027-01-02T07:30:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
            .toMatchObject({ totalUnits: dizzy ? 0 : 2, unit: "tab" });
        } else {
          expect(() => nextDueDosesDetailed(input, query)).toThrow("event offset range does not specify an exact administration time");
          expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
            .toThrow("event offset range does not specify an exact administration time");
        }
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


import { FhirPeriodUnit as q622901PeriodUnit } from "../src";

describe("FULL622901 NEXT and authored option obligations", () => {


  for (const [words, frequency] of [["daily", 1], ["twice daily", 2]] as const) {
    it("B12 retains both predecessor options before applying " + words, () => {
      const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast for 7 days, then take 2 tablets " + words + " at the same times";
      const parsed = parseSig(source), original = structuredClone(parsed);
      const native = parsed.meta.canonical.course!, projected = projectCanonicalCourse(native);
      for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(2);
        const first = course.stages[0].administrations, second = course.stages[1].administrations;
        expect(first).toHaveLength(2);
        expect(first.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
        expect(first.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
        expect(first.map(member => member.amounts[0].quantity?.value)).toEqual([1, 1]);
        expect(first[0].choice).toBeDefined(); expect(first[1].choice).toBeDefined();
        expect(first[0].choice!.groupId).toBe(first[1].choice!.groupId);
        expect(first[0].choice!.branchId).not.toBe(first[1].choice!.branchId);
        expect(second).toHaveLength(frequency === 1 ? 2 : 1);
        expect(second.every(member => member.schedule?.recurrence?.frequency === frequency &&
          member.amounts[0].quantity?.value === 2)).toBe(true);
        for (const [index, member] of first.entries()) {
          const choice = member.choice!;
          if (frequency === 1) expect(second[index].choice).toEqual(choice);
          else {
            expect(second[0].choice).toBeUndefined();
            expect(second[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
          }
          const options = {
            orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
            timeZone: "UTC", eventClock: { CM: "08:00" }, limit: frequency + 1,
            alternativeChoices: { [choice.groupId]: choice.branchId },
            config: { frequencyDefaults: { byCode: { BID: ["09:00", "17:00"] } } }
          };
          expect(nextDueDosesDetailed(input, options).map(item => item.time))
            .toEqual((frequency === 1 ? [index ? "09:00" : "07:30"] : ["09:00", "17:00"])
              .map(clock => "2027-01-08T" + clock + ":00+00:00")
              .concat("2027-01-09T" + (frequency === 1 && !index ? "07:30" : "09:00") + ":00+00:00"));
        }
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    });
  }

  for (const hours of [["08", "20"], ["08", "14", "20"]]) {
    it("B13 spells the OR connector between every clock option " + hours.join("-"), () => {
      const source = "รับประทาน 1 เม็ด เวลา " + hours.map(hour => Number(hour) + " นาฬิกา").join(" หรือ ");
      const parsed = parseSig(source), original = structuredClone(parsed);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(hours.length);
        expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
        expect(new Set(members.map(member => member.choice?.branchId)).size).toBe(hours.length);
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          const prefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
          expect(text.split(prefix)).toHaveLength(2);
          const body = text.split(prefix)[1];
          const alternatives = body.split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
          expect(alternatives).toHaveLength(hours.length);
          expect(body).not.toMatch(locale === "en" ? /\band\b/iu : /และ/u);
          const english = { "08": "8:00 am", "14": "2:00 pm", "20": "8:00 pm" };
          for (const [index, hour] of hours.entries()) {
            const clocks = alternatives[index].match(/\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m)?/giu) ?? [];
            expect(clocks).toEqual([locale === "en" ? english[hour as keyof typeof english] : hour + ":00"]);
          }
        }
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    });
  }
});


import { EventTiming as q622901TimingEvent } from "../src";
import type {
  FhirDosage as Q622901R5Dosage,
  FhirR6DosageInstruction as Q622901R6Instruction,
} from "../src/types";


describe("FULL6258152420 continuation allowance ownership", () => {
  it("continues a NEXT event choice without copying the completed phase count", () => {
    const parsed = parseSig("Take 1 tablet the next day 30 minutes before or 1 hour after breakfast then add 1 tablet at bedtime for 7 days");
    for (const [formIndex, input] of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)].entries()) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const first = course.stages[0].administrations.filter(member => member.choice);
      const continued = course.stages[1].administrations.filter(member => member.choice);
      expect(first).toHaveLength(2);
      expect(continued).toHaveLength(2);
      expect(first.map(member => member.schedule?.recurrence?.count)).toEqual([1, 1]);
      expect(continued.map(member => member.choice)).toEqual(first.map(member => member.choice));
      expect(continued.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      for (const member of continued) {
        expect(member.schedule?.recurrence?.count).toBeUndefined();
        expect(member.schedule?.recurrence?.countMax).toBeUndefined();
        expect(member.schedule?.recurrence?.courseLength).toMatchObject({ value: 7, unit: formIndex === 0 ? "d" : "days" });
      }
      const expectedQuantity = formIndex === 0
        ? { value: 1, unit: "tab" }
        : { value: 1, unit: "tab", system: "http://standardterms.edqm.eu", code: "15054000" };
      for (const [index, clock] of ["07:30", "09:00"].entries()) {
        const choice = first[index].choice!;
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-05T00:00:00Z", timeZone: "UTC",
          eventClock: { CM: "08:00", HS: "22:00" }, limit: 2,
          alternativeChoices: { [choice.groupId]: choice.branchId }
        };
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, amounts: dose.administration.amounts?.map(amount => amount.quantity)
        }))).toEqual([
          { time: "2027-01-05T" + clock + ":00+00:00", amounts: [expectedQuantity] },
          { time: "2027-01-05T22:00:00+00:00", amounts: [expectedQuantity] }
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
  });
});


import * as q626717 from "../src";
const q626717Views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!,
  structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
  structuredClone(parsed.fhirNext)
];
const q626717Query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 4, eventClock: { CM: "08:00", HS: "22:00" }
};

describe("FULL6267172150 provider and continuation ownership", () => {
  it("I13 ends only the predecessor shared allowance when the selected dose changes for seven days", () => {
    const sources = [
      "Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime for 3 doses, then increase only the after-breakfast dose to 2 tablets for 7 days",
      "Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime for 7 days, then increase only the after-breakfast dose to 2 tablets for 7 days"
    ];
    for (const [sourceIndex, source] of sources.entries()) {
      const parsed = parseSig(source), original = structuredClone(parsed);
      for (const [formIndex, input] of q626717Views(parsed).entries()) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(2);
        const first = course.stages[0].administrations, next = course.stages[1].administrations;
        expect(first).toHaveLength(3); expect(next).toHaveLength(3);
        const oldChoices = first.filter(member => member.choice), newChoices = next.filter(member => member.choice);
        expect(newChoices.map(member => member.choice)).toEqual(oldChoices.map(member => member.choice));
        if (sourceIndex === 0) {
          for (const member of first) expect(member.schedule?.recurrence?.sharedCount)
            .toMatchObject({ count: 3, sameAdministration: true });
        }
        for (const [anchor, amount, offset] of [["HS", 1, undefined], ["ACM", 1, 30], ["PCM", 2, 60]] as const) {
          const member = next.find(item => item.schedule?.recurrence?.anchors?.[0] === anchor)!;
          expect(member).toBeDefined();
          expect(member.amounts[0].quantity).toMatchObject({ value: amount, unit: "tab" });
          expect(member.schedule?.recurrence?.offset).toBe(offset);
          expect(member.schedule?.recurrence?.courseLength).toMatchObject({ value: 7, unit: formIndex === 0 ? "d" : "days" });
          expect(member.schedule?.recurrence?.count).toBeUndefined();
          expect(member.schedule?.recurrence?.countMax).toBeUndefined();
          expect(member.schedule?.recurrence?.sharedCount?.count).toBeUndefined();
          expect(member.schedule?.recurrence?.sharedCount?.countMax).toBeUndefined();
          if (sourceIndex === 0 && amount === 1) {
            expect(member.schedule?.recurrence?.sharedCount?.groupId).toBe(first[0].schedule?.recurrence?.sharedCount?.groupId);
            expect(member.schedule?.recurrence?.sharedCount?.sameAdministration).toBe(true);
          }
        }
        const day = sourceIndex === 0 ? 6 : 10;
        for (const [index, clock] of ["07:30", "09:00"].entries()) {
          const choice = oldChoices[index].choice!, breakfastAmount = index === 0 ? 1 : 2;
          const date = "2027-01-" + String(day).padStart(2, "0");
          const options = { ...q626717Query, from: date + "T00:00:00Z",
            alternativeChoices: { [choice.groupId]: choice.branchId } };
          if (sourceIndex === 0) {
            const transition = nextDueDosesDetailed(input, { ...options,
              from: "2027-01-01T00:00:00Z", limit: 5 });
            expect(transition.map(dose => ({ time: dose.time,
              amount: dose.administration.amounts[0].quantity?.value }))).toEqual([
              { time: "2027-01-01T" + clock + ":00+00:00", amount: 1 },
              { time: "2027-01-01T22:00:00+00:00", amount: 1 },
              { time: "2027-01-02T" + clock + ":00+00:00", amount: 1 },
              { time: "2027-01-02T22:00:00+00:00", amount: 1 },
              { time: "2027-01-03T" + clock + ":00+00:00", amount: breakfastAmount }
            ]);
            expect(transition.map(dose => dose.source?.stageIndex)).toEqual([0, 0, 0, 1, 1]);
          }
          expect(nextDueDosesDetailed(input, options).map(dose => ({
            time: dose.time, amount: dose.administration.amounts[0].quantity?.value
          }))).toEqual([day, day + 1].flatMap(value => {
            const date = "2027-01-" + String(value).padStart(2, "0");
            return [{ time: date + "T" + clock + ":00+00:00", amount: breakfastAmount },
              { time: date + "T22:00:00+00:00", amount: 1 }];
          }));
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: q626717.FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: index === 0 ? 4 : 6, unit: "tab" });
        }
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
  });

  it("B02 gives the registered suffix provider the complete numeric head without consuming a dose fraction", () => {
    const previous = q626717.getMedicationLexerLocalePack("en")!;
    const providerClocks: unknown[] = [];
    const observed: Array<{ source: string; hasNumericHead: boolean }> = [];
    q626717.registerMedicationLexerLocalePack({
      ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours-local"]],
      apply(tokens, source) {
        const before = structuredClone(tokens), base = previous.apply(tokens, source);
        if (source === "Take 1 tablet at octoclock/20 hours-local" && base.some(token => token.lower === "hours-local"))
          providerClocks.push(...base.filter(token => token.lower === "octoclock"));
        const output = base.map((token, index) =>
          token.lower === "octoclock" && token.kind === "WORD"
            ? { ...token, canonical: "08:00:00" }
            : token.lower === "hours-local" && base[index - 1]?.kind === "NUMBER"
            ? { ...token, clockSuffixLength: 1 } : token);
        expect(tokens).toStrictEqual(before);
        observed.push({ source, hasNumericHead: base.some((token, index) =>
          token.lower === "hours-local" && base[index - 1]?.kind === "NUMBER" && base[index - 1].value === 20) });
        return output;
      }
    });
    try {
      for (const [source, amount, clocks] of [
        ["Take 1 tablet at 08:00/20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1 tablet at octoclock/20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1 tablet at 08:00 / 20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1/2 tablet at 20 hours-local", 0.5, ["20:00:00"]]
      ] as const) {
        const start = observed.length;
        const parsed = parseSig(source, { locale: "en" }), original = structuredClone(parsed);
        expect(observed.slice(start).some(row => row.source === source && row.hasNumericHead)).toBe(true);
        for (const input of q626717Views(parsed)) {
          const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
          expect(members).toHaveLength(1);
          expect(members[0].amounts[0].quantity).toMatchObject({ value: amount, unit: "tab" });
          expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
          const expected = [1, 2, 3, 4].flatMap(day => clocks.map(clock =>
            "2027-01-0" + day + "T" + clock + "+00:00")).slice(0, 4);
          expect(nextDueDosesDetailed(input, q626717Query).map(dose => dose.time)).toEqual(expected);
          expect(calculateTotalUnits({ dosage: input, ...q626717Query, durationValue: 2, durationUnit: q626717.FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: amount * clocks.length * 2, unit: "tab" });
          expect(input).toStrictEqual(before);
        }
        expect(parsed).toStrictEqual(original);
      }
      expect(providerClocks).toContainEqual(expect.objectContaining({
        original: "octoclock", canonical: "08:00:00", kind: "TIME_LIKE", sourceStart: 17, sourceEnd: 26
      }));
      const temporary = q626717.getMedicationLexerLocalePack("en")!;
      q626717.registerMedicationLexerLocalePack({ locale: "en", apply: previous.apply });
      expect(q626717.getMedicationLexerLocalePack("en")?.clockSuffixSequences)
        .toStrictEqual(temporary.clockSuffixSequences);
    } finally {
      q626717.registerMedicationLexerLocalePack(previous);
    }
    const restored = q626717.getMedicationLexerLocalePack("en")!;
    expect(restored.apply).toBe(previous.apply);
    expect(restored.clockSuffixSequences).toStrictEqual(previous.clockSuffixSequences);
  });
});

describe("FULL6274849664 retained daily positions after a restricted replacement", () => {
  const cases = [
    {
      id: "I10 restricted replacement partitions the explicit twice-daily positions",
      source: "Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 10 pm for 7 days, then increase only the after-breakfast dose to 2 tablets for 7 days",
      explicit: true
    },
    {
      id: "I10 unchanged bedtime control preserves the original selected positions",
      source: "Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime for 7 days, then increase only the after-breakfast dose to 2 tablets for 7 days",
      explicit: false
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const parsed = parseSig(fixture.source), original = structuredClone(parsed);
    if (fixture.explicit) {
      const replacement = parsed.meta.canonical.course!.stages[1].administrations.find(
        member => member.schedule?.recurrence?.anchors?.[0] === "PCM"
      )!.syntax!.schedule!;
      expect(Object.keys(replacement)).toStrictEqual([
        "when", "duration", "durationUnit", "evidence", "offset", "frequency", "period", "periodUnit", "timingCode"
      ]);
      expect(replacement.timingCode).toBeUndefined();
    }
    for (const input of q626717Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const first = course.stages[0].administrations, next = course.stages[1].administrations;
      expect(first).toHaveLength(3);
      expect(next).toHaveLength(3);
      const originalChoices = first.filter(member => member.choice);
      expect(originalChoices).toHaveLength(2);
      expect(next.filter(member => member.choice).map(member => member.choice))
        .toEqual(originalChoices.map(member => member.choice));
      for (const members of [first, next]) {
        for (const [anchor, offset] of [["ACM", 30], ["PCM", 60]] as const) {
          const selected = members.find(member => member.schedule?.recurrence?.anchors?.[0] === anchor)!;
          expect(selected.choice).toBeDefined();
          expect(selected.schedule?.recurrence?.offset).toBe(offset);
          expect(selected.amounts[0].quantity).toMatchObject({
            value: members === next && anchor === "PCM" ? 2 : 1, unit: "tab"
          });
        }
        expect(members.find(member => !member.choice)!.amounts[0].quantity)
          .toMatchObject({ value: 1, unit: "tab" });
        if (fixture.explicit) for (const member of members)
          expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      }
      const options = {"from":"2027-01-10T00:00:00Z","orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":4,"eventClock":{"CM":"08:00","HS":"22:00"}};
      const savedOptions = structuredClone(options);
      const unresolved = expect.objectContaining({ code: "alternative-choice-required" });
      expect(() => q626717.nextDueDoses(input, options)).toThrowError(unresolved);
      expect(() => nextDueDosesDetailed(input, options)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ dosage: input, ...options,
        durationValue: 2, durationUnit: q626717.FhirPeriodUnit.Day })).toThrowError(unresolved);
      for (const [index, clock] of ["07:30", "09:00"].entries()) {
        const choice = originalChoices[index].choice!;
        const selected = { ...options, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const saved = structuredClone(selected);
        const times = ["2027-01-10T" + clock + ":00+00:00", "2027-01-10T22:00:00+00:00",
          "2027-01-11T" + clock + ":00+00:00", "2027-01-11T22:00:00+00:00"];
        expect(q626717.nextDueDoses(input, selected)).toStrictEqual(times);
        expect(nextDueDosesDetailed(input, selected).map(dose => ({
          time: dose.time, value: dose.administration.amounts[0].quantity?.value
        }))).toStrictEqual(times.map((time, position) => ({
          time, value: index === 1 && position % 2 === 0 ? 2 : 1
        })));
        expect(calculateTotalUnits({ dosage: input, ...selected,
          durationValue: 2, durationUnit: q626717.FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: index === 1 ? 6 : 4, unit: "tab" });
        expect(selected).toStrictEqual(saved);
      }
      expect(options).toStrictEqual(savedOptions);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});

describe("FULL6277018727 complete daily choice positions", () => {
  const cases = [
    {"key":"I14","id":"I14 keeps separate breakfast dinner and bedtime shares after a dinner replacement","source":"Take 1 tablet three times daily 30 minutes before or 1 hour after breakfast and dinner at bedtime for 7 days, then increase only the dinner dose to 2 tablets for 7 days.","values":[1,2,1],"day":4,"total":49},
    {"key":"I15","id":"I15 twice-daily held breakfast and independent 20:00 same-times successor","source":"Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 20:00 for 7 days; hold the before-breakfast dose if dizzy; then take 2 tablets at the same times for 7 days.","values":[2,2],"day":4,"total":42},
    {"key":"I16","id":"I16 keeps one independent clock when both breakfast options move to a new dose","source":"Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 20:00 for 7 days, then increase only the breakfast dose to 2 tablets for 7 days.","values":[2,1],"day":3,"total":35},
    {"key":"I17","id":"I17 keeps one daily breakfast when only the independent clock changes dose","source":"Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 20:00 for 7 days, then increase only the 20:00 dose to 2 tablets for 7 days.","values":[1,2],"day":3,"total":35}
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const parsed = parseSig(fixture.source), original = structuredClone(parsed);
    for (const input of q626717Views(parsed)) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const first = course.stages[0].administrations, next = course.stages[1].administrations;
      const dinner = fixture.key === "I14", hold = fixture.key === "I15";
      expect(first).toHaveLength(3);
      expect(next).toHaveLength(dinner ? 5 : 3);
      const alternatives = first.filter(member => member.choice);
      expect(alternatives).toHaveLength(2);
      expect(alternatives[0].choice!.groupId).toBe(alternatives[1].choice!.groupId);
      expect(alternatives[0].choice!.branchId).not.toBe(alternatives[1].choice!.branchId);
      for (const members of [first, next]) {
        const independent = members.filter(member => !member.choice);
        expect(independent).toHaveLength(1);
        if (dinner) expect(independent[0].schedule?.recurrence?.anchors).toEqual(["HS"]);
        else expect(independent[0].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
        expect(independent[0].schedule?.recurrence?.offset).toBeUndefined();
        expect(independent[0].amounts[0].quantity).toMatchObject({
          value: members === first ? 1 : fixture.values[fixture.values.length - 1], unit: "tab"
        });
        for (const member of members) expect(member.schedule?.recurrence).toMatchObject({
          frequency: dinner && members === first && member.choice ? 2 : 1,
          period: 1, periodUnit: "d", courseLength: { value: 7 }
        });
      }
      if (hold) {
        expect(alternatives[0].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
        expect(alternatives[1].predicate).toBeUndefined();
        expect(next.every(member => !member.predicate)).toBe(true);
      }
      const options = { from: "2027-01-08T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: fixture.values.length, eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" } };
      const originalOptions = structuredClone(options);
      const unresolved = expect.objectContaining({ code: "alternative-choice-required" });
      expect(() => q626717.nextDueDoses(input, options)).toThrowError(unresolved);
      expect(() => nextDueDosesDetailed(input, options)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toThrowError(unresolved);
      for (const [index, branch] of alternatives.entries()) {
        const choice = branch.choice!, anchors = index ? ["PCM", "PCV"] : ["ACM", "ACV"];
        expect(branch.schedule?.recurrence?.anchors).toEqual(dinner ? anchors : [anchors[0]]);
        expect(branch.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(branch.schedule?.recurrence?.offset).toBe(index ? 60 : 30);
        for (const [position, anchor] of anchors.slice(0, dinner ? 2 : 1).entries()) {
          const member = next.find(item => item.schedule?.recurrence?.anchors?.[0] === anchor)!;
          expect(member.choice).toStrictEqual(choice);
          expect(member.schedule?.recurrence?.anchors).toEqual([anchor]);
          expect(member.schedule?.recurrence?.offset).toBe(index ? 60 : 30);
          expect(member.amounts[0].quantity).toMatchObject({ value: fixture.values[position], unit: "tab" });
        }
        const clocks = [index ? "09:00" : "07:30", ...(dinner ? [index ? "19:00" : "17:30", "22:00"] : ["20:00"])];
        const times = clocks.map(clock => "2027-01-08T" + clock + ":00+00:00");
        for (const dizzy of hold ? [false, true] : [false]) {
          const selected = { ...options, alternativeChoices: { [choice.groupId]: choice.branchId },
            ...(hold ? { evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { dizzy }) } : {}) };
          const before = { ...selected, alternativeChoices: { ...selected.alternativeChoices } };
          expect(q626717.nextDueDoses(input, selected)).toStrictEqual(times);
          expect(nextDueDosesDetailed(input, selected).map(item => ({
            time: item.time, value: item.administration.amounts[0].quantity?.value, choice: item.administration.choice
          }))).toStrictEqual(times.map((time, pos) => ({
            time, value: fixture.values[pos], choice: pos === times.length - 1 ? undefined : choice
          })));
          expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 1, durationUnit: "d" }))
            .toMatchObject({ totalUnits: fixture.day, unit: "tab" });
          if (hold) {
            const phaseOne = { ...selected, from: options.orderedAt };
            const earlyClocks = index === 0 && dizzy ? ["20:00"] : clocks;
            expect(q626717.nextDueDoses(input, phaseOne).filter(time => time.startsWith("2027-01-01T")))
              .toEqual(earlyClocks.map(clock => "2027-01-01T" + clock + ":00+00:00"));
            const firstWeek = ["01", "02", "03", "04", "05", "06", "07"].flatMap(day =>
              earlyClocks.map(clock => "2027-01-" + day + "T" + clock + ":00+00:00"));
            // Include the next phase's first dose so an extra late dose on day seven cannot hide at the limit.
            expect(q626717.nextDueDoses(input, { ...phaseOne, limit: firstWeek.length + 1 }))
              .toStrictEqual([...firstWeek, times[0]]);
            expect(calculateTotalUnits({ dosage: input, ...phaseOne, durationValue: 1, durationUnit: "d" }))
              .toMatchObject({ totalUnits: earlyClocks.length, unit: "tab" });
          }
          expect(calculateTotalUnits({ dosage: input, ...selected, from: options.orderedAt,
            durationValue: 14, durationUnit: "d" })).toMatchObject({
              totalUnits: hold && dizzy && index === 0 ? 35 : fixture.total, unit: "tab"
            });
          expect(q626717.nextDueDoses(input, { ...selected, from: "2027-01-15T00:00:00Z" })).toStrictEqual([]);
          expect(selected).toStrictEqual(before);
        }
      }
      expect(options).toStrictEqual(originalOptions);
      expect(input).toStrictEqual(saved);
    }
    expect(parsed).toStrictEqual(original);
  });
});

describe("dose ownership across clocks and delayed repeats", () => {
  const start = "2027-01-04T00:00:00Z";
  const week = {
    orderedAt: start, from: start, timeZone: "UTC", eventClock: { EVE: "18:00" },
    durationValue: 7, durationUnit: "d" as const
  };
  const forms = (source: string) => {
    const p = parseSig(source);
    return [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)];
  };

  it("keeps each meridiem clock alternative on one dose", () => {
    for (const [source, amount, unit] of [
      ["Dissolve 1 tablet in water then drink at 7 AM or 9 PM.", 1, "tab"],
      ["Take 2 capsules at 7 AM or 9 PM.", 2, "cap"]
    ] as const) {
      for (const input of forms(source)) {
        const original = structuredClone(input);
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["07:00:00"], ["21:00:00"]]);
        if (unit === "tab") {
          for (const member of members) {
            expect(member.syntax?.instructionGraph?.actions[0].predicate.semanticClass).toBe("prepare");
          }
          for (const locale of ["en", "th"] as const) {
            const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
            const options = text.split(locale === "en" ? /\s+or\s+/iu : /หรือ/u);
            expect(options).toHaveLength(2);
            for (const option of options) {
              expect(option).toMatch(locale === "en" ? /dissolve 1 tablet in water/iu : /ละลาย\s*1 เม็ดในน้ำ/u);
            }
            const [morning, evening] = options;
            expect(morning).toMatch(locale === "en" ? /drink[^;]*\b(?:7(?::00)? am|07:00)\b/iu : /ดื่ม[^;]*07:00/u);
            expect(evening).toMatch(locale === "en" ? /drink[^;]*\b(?:9(?::00)? pm|21:00)\b/iu : /ดื่ม[^;]*21:00/u);
          }
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })
            .match(/dissolve 1 tablet in water/gi)).toHaveLength(2);
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
            .match(/ละลาย\s*1 เม็ดในน้ำ/g)).toHaveLength(2);
        }
        expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
        expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
        expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
          expect.objectContaining({ code: "alternative-choice-required" }));
        for (const [index, member] of members.entries()) {
          const choice = member.choice!;
          const selected = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
          const clock = index === 0 ? "07:00" : "21:00";
          const due = nextDueDosesDetailed(input, { ...selected, limit: 7 });
          expect(due.map(d => d.time)).toEqual(["04", "05", "06", "07", "08", "09", "10"].map(
            day => "2027-01-" + day + "T" + clock + ":00+00:00"));
          for (const d of due) expect(d.administration.amounts).toMatchObject([{ quantity: { value: amount, unit } }]);
          expect(calculateTotalUnits({ dosage: input, ...selected })).toMatchObject({ totalUnits: 7 * amount, unit });
        }
        expect(input).toStrictEqual(original);
      }
    }
  });

  it("retains one prepared amount across serial daily clocks", () => {
    for (const [list, clocks] of [
      ["7 AM, 1 PM, and 9 PM", ["07:00", "13:00", "21:00"]],
      ["7 AM and 9 PM", ["07:00", "21:00"]]
    ] as const) {
      for (const input of forms("Dissolve 1 tablet in water then drink daily at " + list + ".")) {
        const original = structuredClone(input);
        const due = nextDueDosesDetailed(input, { ...week, limit: clocks.length + 1 });
        expect(due.map(d => d.time)).toEqual([
          ...clocks.map(time => "2027-01-04T" + time + ":00+00:00"), "2027-01-05T07:00:00+00:00"
        ]);
        for (const d of due) expect(d.administration.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 7 * clocks.length, unit: "tab" });
        expect(input).toStrictEqual(original);
      }
    }
  });

  it("keeps the first Thai dose immediate and the repeat delayed", () => {
    for (const gap of ["", " "]) {
      const source = "รับประทาน 5 มล." + gap + "ทันที รับประทานซ้ำ 5 มล." + gap + "หลัง 4 ชั่วโมง";
      for (const input of forms(source)) {
        const original = structuredClone(input);
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const actions = members[0].syntax?.instructionGraph?.actions.filter(a => a.predicate.lemma === "repeat");
        expect(actions).toHaveLength(1);
        expect(actions![0].args.filter(a => a.role === "amount")).toMatchObject([
          { quantity: { value: 5, unit: "mL" } }
        ]);
        expect(actions![0].args.filter(a => a.role === "duration")).toMatchObject([
          { quantity: { value: 4, unit: "h" } }
        ]);
        // A dependent repeat is not another independently scheduled administration.
        const due = nextDueDosesDetailed(input, { ...week, limit: 3 });
        expect(due.map(d => d.time)).toEqual(["2027-01-04T00:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 5, unit: "mL" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/5 mL.*immediately.*repeat 5 mL after 4 hours/i);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toMatch(/5 มิลลิลิตร.*ทันที.*ซ้ำ 5 มิลลิลิตร.*หลัง 4 ชั่วโมง/);
        expect(input).toStrictEqual(original);
      }

      const named = "1 เม็ดทันที, กินซ้ำ ยาเอ 5 มล." + gap + "หลัง 4 ชั่วโมง";
      for (const input of forms(named)) {
        const before = structuredClone(input);
        const action = importCanonicalCourse(input).stages[0].administrations[0].syntax
          ?.instructionGraph?.actions.find(a => a.predicate.lemma === "repeat");
        expect(action?.args.filter(a => a.role === "object")).toMatchObject([{ text: "ยาเอ" }]);
        expect(action?.args.filter(a => a.role === "amount")).toMatchObject([
          { quantity: { value: 5, unit: "mL" } }
        ]);
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(th.match(/5\s*(?:มิลลิลิตร|มล)/g)).toHaveLength(1);
        expect(th).toContain("ยาเอ");
        const due = nextDueDosesDetailed(input, { ...week, limit: 3 });
        expect(due.map(d => d.time)).toEqual(["2027-01-04T00:00:00+00:00"]);
        expect(due[0].administration.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        expect(input).toStrictEqual(before);
      }
    }
  });
});

import { setDosageAlternativeChoice } from "../src/dosage-course";
import type { FhirR6DosageInstruction } from "../src/types";

const source = "Instill 1 drop in the left eye and 2 drops in the right eye 30 minutes before or 60 minutes after breakfast";
const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2
};

describe("one authored trailing event choice across eye doses", () => {
  it.each(["native", "r5", "r6"] as const)("selects both eyes together in %s", view => {
    const parsed = parseSig(source), savedParsed = JSON.stringify(parsed);
    const input = view === "native" ? parsed.meta.canonical.course!
      : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const savedInput = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts[0].quantity?.value)).toEqual([1, 1, 2, 2]);
    expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
    expect(members.every(member => member.choice && !member.choice.nested)).toBe(true);
    expect(members[0].choice).toEqual(members[2].choice);
    expect(members[1].choice).toEqual(members[3].choice);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    for (const [index, clock] of ["07:30", "09:00"].entries()) {
      const choice = members[index].choice!;
      const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const due = nextDueDosesDetailed(input, selected);
      expect(due.map(dose => dose.time)).toEqual(Array(2).fill("2027-01-01T" + clock + ":00+00:00"));
      expect(due.map(dose => ({
        target: dose.administration.target?.coding?.[0].code,
        quantity: dose.administration.amounts[0].quantity?.value
      }))).toEqual([
        { target: "1290031003", quantity: 1 },
        { target: "1290032005", quantity: 2 }
      ]);
      expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "drop" });
    }
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/Choose one:/g)).toHaveLength(1);
    expect(th.match(/เลือกอย่างใดอย่างหนึ่ง:/g)).toHaveLength(1);
    for (const [label, left, right] of [
      [en, /1 drop [^;()]+ in the left eye/g, /2 drops [^;()]+ in the right eye/g],
      [th, /ตาซ้าย ครั้งละ 1 หยด/g, /ตาขวา ครั้งละ 2 หยด/g]
    ] as const) {
      const options = label.match(/\([^()]+\)/g)!;
      expect(options).toHaveLength(2);
      const before = label === en ? /30 minutes before breakfast/g : /ก่อนอาหารเช้า\s*30 นาที/g;
      const after = label === en ? /(?:1 hour|60 minutes) after breakfast/g : /หลังอาหารเช้า\s*(?:1 ชั่วโมง|60 นาที)/g;
      expect(options[0].match(before)).toHaveLength(2);
      expect(options[1].match(after)).toHaveLength(2);
      for (const option of options) {
        expect(option.match(left)).toHaveLength(1);
        expect(option.match(right)).toHaveLength(1);
      }
    }
    expect(JSON.stringify(input)).toBe(savedInput);
    expect(JSON.stringify(parsed)).toBe(savedParsed);
  });

  it("holds both distinct site doses across all their daily clocks", () => {
    const left = "Instill 1 drop in the left eye twice daily at 8 am and 8 pm";
    const right = "2 drops in the right eye twice daily at 8 am and 8 pm";
    const hold = ". Hold both doses if eye pain.";
    const parsed = parseSig(left + " and " + right + hold);
    expect(parsed.warnings.join(" ")).not.toContain("Unresolved medication-condition target");
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      for (const pain of [false, true]) {
        const options = { ...query, limit: 4, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { "eye pain": pain }) };
        const due = nextDueDosesDetailed(input, options);
        expect(due.map(dose => [dose.time.slice(11, 16), dose.administration.target?.coding?.[0].code,
          dose.administration.amounts[0].quantity?.value])).toEqual(pain ? [] : [
          ["08:00", "1290031003", 1], ["08:00", "1290032005", 2],
          ["20:00", "1290031003", 1], ["20:00", "1290032005", 2]
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: pain ? 0 : 6, unit: "drop" });
      }
    }
    for (const other of [" or " + right, " and " + right.replace("right", "left")]) {
      const ambiguous = parseSig(left + other + hold);
      expect(ambiguous.warnings.join(" ")).toContain("Unresolved medication-condition target");
      expect(ambiguous.meta.canonical.course!.stages[0].administrations.every(item => !item.predicate)).toBe(true);
    }
  });

  it("keeps independently authored identical choices independent", () => {
    const parsed = parseSig("Instill 1 drop in the left eye 30 minutes before or 60 minutes after breakfast; instill 2 drops in the right eye 30 minutes before or 60 minutes after breakfast");
    const course = parsed.meta.canonical.course!;
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(4);
    expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(2);
    const first = members[0].choice!, second = members[3].choice!;
    const due = nextDueDosesDetailed(course, { ...query,
      alternativeChoices: { [first.groupId]: first.branchId, [second.groupId]: second.branchId } });
    expect(due.map(dose => dose.time)).toEqual(["2027-01-01T07:30:00+00:00", "2027-01-01T09:00:00+00:00"]);
    expect(due.map(dose => ({
      time: dose.time, target: dose.administration.target?.coding?.[0].code,
      quantity: dose.administration.amounts[0].quantity
    }))).toEqual([
      { time: "2027-01-01T07:30:00+00:00", target: "1290031003", quantity: { value: 1, unit: "drop" } },
      { time: "2027-01-01T09:00:00+00:00", target: "1290032005", quantity: { value: 2, unit: "drop" } }
    ]);
  });

  it("keeps the same shared source choice through async parsing and lint", async () => {
    const async = await parseSigAsync(source);
    const members = async.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
    const linted = lintSig(source);
    expect(linted.items).toHaveLength(4);
    expect(new Set(linted.items.map(row => row.result.meta.canonical.administration?.choice?.groupId)).size).toBe(1);
    for (const result of [members, linted.items.map(row => row.result.meta.canonical.administration!)]) {
      expect(result).toHaveLength(4);
      expect(result.every(member => member.choice?.groupId && member.choice.branchId && !member.choice.nested)).toBe(true);
      expect(new Set(result.map(member => member.choice!.groupId)).size).toBe(1);
      const branches = [...new Set(result.map(member => member.choice!.branchId))];
      expect(branches).toHaveLength(2);
      for (const branch of branches) {
        expect(result.filter(member => member.choice!.branchId === branch).map(member => ({
          target: member.target?.coding?.[0].code, quantity: member.amounts[0].quantity
        }))).toEqual([
          { target: "1290031003", quantity: { value: 1, unit: "drop" } },
          { target: "1290032005", quantity: { value: 2, unit: "drop" } }
        ]);
        const expectedTiming = branch === branches[0] ? { anchors: ["ACM"], offset: 30 } : { anchors: ["PCM"], offset: 60 };
        expect.soft(result.filter(member => member.choice!.branchId === branch)
          .map(member => ({ anchors: member.schedule?.recurrence?.anchors, offset: member.schedule?.recurrence?.offset })))
          .toEqual([expectedTiming, expectedTiming]);
      }
    }
  });
});

function independentNestedWire(singleStage = false): FhirR6DosageInstruction {
  const member = (id: string, amount: number, branch: string, nested?: string) => {
    const row = { id, method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: amount, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    setDosageAlternativeChoice(row, { groupId: "dose-plan", branchId: branch,
      nested: nested ? { groupId: "start-plan", branchId: nested } : undefined });
    return row;
  };
  const standard = member("standard", 1, "standard");
  const loading = member("early", 2, "loading", "early");
  const delayed = member("delayed", 2, "loading", "delayed");
  return { step: singleStage
    ? [{ component: [standard, loading, delayed] }]
    : [{ component: [standard, loading] }, { component: [delayed] }] };
}

describe("nested choices supplied in independent FHIR stages", () => {
  it.each(["r5", "r6"] as const)("keeps one course-wide nested selection in %s", view => {
    const wire = independentNestedWire();
    const input = view === "r5" ? fresh(toFhirR5Dosages(wire)) : fresh(wire);
    const saved = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.choice?.nested?.branchId)).toEqual([undefined, "early", "delayed"]);
    for (const locale of ["en", "th"] as const) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text.match(locale === "en" ? /Choose one:/g : /เลือกอย่างใดอย่างหนึ่ง:/g)).toHaveLength(2);
      expect(text).toContain("(3)");
      expect(text).toContain("(4)");
    }
    expect(JSON.stringify(input)).toBe(saved);
  });

  it("retains ordinary single-stage nested wording", () => {
    const wire = independentNestedWire(true);
    const en = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(wire, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/Choose one:/g)).toHaveLength(2);
    expect(th.match(/เลือกอย่างใดอย่างหนึ่ง:/g)).toHaveLength(2);
    expect(en).not.toContain("(3)");
  });
});


describe("shared measured choices retain their complete event list", () => {
  it.each(["native", "r5", "r6"] as const)("selects both meals with their shared measured relation in %s", view => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner");
    const input = view === "native" ? parsed.meta.canonical.course!
      : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members.map(member => member.schedule?.recurrence?.anchors))
      .toEqual([["ACM", "ACV"], ["PCM", "PCV"]]);
    expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
    for (const [index, times] of [["07:30", "17:30"], ["09:00", "19:00"]].entries()) {
      const choice = members[index].choice!;
      const options = { ...query, eventClock: { CM: "08:00", CV: "18:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(input, options).map(dose => dose.time))
        .toEqual(times.map(time => "2027-01-01T" + time + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("before breakfast");
    expect(text).toContain("before dinner");
    expect(text).toContain("after breakfast");
    expect(text).toContain("after dinner");
    const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    for (const meal of ["breakfast", "dinner"]) {
      expect.soft(text).toMatch(new RegExp("(?<![\\d.])30 minutes before " + meal, "iu"));
      expect.soft(text).toMatch(new RegExp("(?<![\\d.])(?:1 hour|60 minutes) after " + meal, "iu"));
    }
    for (const meal of ["อาหารเช้า", "อาหารเย็น"]) {
      expect.soft(thai).toMatch(new RegExp("ก่อน" + meal + "\\s*(?<![\\d.])30\\s*นาที", "u"));
      expect.soft(thai).toMatch(new RegExp("หลัง" + meal + "\\s*(?<![\\d.])(?:1\\s*ชั่วโมง|60\\s*นาที)", "u"));
    }
    const enOptions = q622901Alternatives(text, "en"), thOptions = q622901Alternatives(thai, "th");
    expect(enOptions).toHaveLength(2);
    expect(thOptions).toHaveLength(2);
    for (const option of enOptions) expect(option).toMatch(/(?<![\d.])1\s+tablet\b/iu);
    for (const option of thOptions) expect(option).toMatch(/(?<![\d.])1\s*เม็ด/u);
    for (const meal of ["breakfast", "dinner"]) {
      expect(enOptions[0]).toMatch(new RegExp("(?<![\\d.])30 minutes before " + meal, "iu"));
      expect(enOptions[1]).toMatch(new RegExp("(?<![\\d.])(?:1 hour|60 minutes) after " + meal, "iu"));
    }
    for (const meal of ["อาหารเช้า", "อาหารเย็น"]) {
      expect(thOptions[0]).toMatch(new RegExp("ก่อน" + meal + "\\s*(?<![\\d.])30\\s*นาที", "u"));
      expect(thOptions[1]).toMatch(new RegExp("หลัง" + meal + "\\s*(?<![\\d.])(?:1\\s*ชั่วโมง|60\\s*นาที)", "u"));
    }
    expect(enOptions[0]).not.toMatch(/\bafter\b/iu);
    expect(enOptions[1]).not.toMatch(/\bbefore\b/iu);
    expect(thOptions[0]).not.toContain("หลังอาหาร");
    expect(thOptions[1]).not.toContain("ก่อนอาหาร");
  });

  it("keeps the breakfast-only measured control", () => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast");
    const members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
    expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
  });
});


function boundedNestedWire(mandatoryOpening = false): FhirR6DosageInstruction {
  const wire = independentNestedWire();
  for (const [index, step] of wire.step!.entries()) step.end = {
    contextCode: { coding: [{
      system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start"
    }] }, offsetDuration: { value: (index + 1) * 3, unit: "d" }
  };
  if (mandatoryOpening) {
    const delayedOpening = fresh(wire.step![1].component![0]);
    delayedOpening.id = "delayed-opening";
    wire.step![0].component!.push(delayedOpening);
  }
  return wire;
}

describe("nested choice membership owns inherited stage starts", () => {
  it.each(["r5", "r6"] as const)("does not inherit an end from a removable opening stage in %s", view => {
    const wire = boundedNestedWire();
    const input = view === "r5" ? fresh(toFhirR5Dosages(wire)) : fresh(wire);
    const options = { ...query, alternativeChoices: { "dose-plan": "loading", "start-plan": "delayed" } };
    const due = nextDueDosesDetailed(input, options);
    expect(due.map(dose => dose.time))
      .toEqual(["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"]);
    expect(due.map(dose => ({
      stage: dose.source?.stageIndex, administration: dose.source?.administrationIndex,
      branch: dose.administration.choice?.nested?.branchId
    }))).toEqual([
      { stage: 1, administration: 0, branch: "delayed" },
      { stage: 1, administration: 0, branch: "delayed" }
    ]);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).not.toContain("From 3 days after treatment start");
    expect(en).toContain("6 days after treatment start");
    expect(th).not.toContain("ตั้งแต่3 วันหลังเริ่มการรักษา");
    expect(th).toContain("6 วันหลังเริ่มการรักษา");
  });

  it("keeps the inherited end when every nested opening choice is present", () => {
    const wire = boundedNestedWire(true);
    const text = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("From 3 days after treatment start until 6 days after treatment start");
  });
});

describe("qualified meals retain the complete shared measured choice", () => {
  it.each([
    ["dinner with milk", "breakfast and dinner with milk"],
    ["breakfast with milk", "breakfast with milk and dinner"]
  ])("retains the authored list when %s is a selected meal state", (nominal, list) => {
    const instruction = "30 minutes before or 1 hour after " + list;
    const parsed = parseSig("Take 1 tablet " + instruction, {
      instructionConceptMap: {
        [nominal]: { code: "qualified-meal", display: nominal, role: AdviceArgumentRole.MealState }
      }
    });
    for (const input of [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const saved = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      expect(members[0].choice).toBeUndefined();
      for (const locale of ["en", "th"] as const)
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(instruction);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});

describe("site-qualified withholding retains the original timing choice", () => {
  it.each(["left", "right"])("keeps the omission and subsequent call on the selected %s eye", side => {
    const parsed = parseSig("Instill 1 drop in both eyes twice daily; if eye pain, omit the " + side +
      " eye. If dizzy, call your doctor.");
    for (const input of [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.map(member => member.target?.coding?.[0].code).sort()).toEqual(["1290031003", "1290032005"]);
      for (const member of members) {
        const selected = member.target?.coding?.[0].code === (side === "left" ? "1290031003" : "1290032005");
        expect(Boolean(member.predicate)).toBe(selected);
        const graph = member.syntax?.instructionGraph;
        const hold = graph?.actions.findIndex(action => action.predicate.semanticClass === "withhold-administration");
        expect(hold !== undefined && hold >= 0).toBe(selected);
        if (selected) expect(graph?.relations?.some(relation => relation.toActionIndex === hold &&
          relation.targetBindingComplete)).toBe(true);
      }
      const en = formatSig(input, "long", { locale: "en" });
      expect(en.match(/withhold the (?:left|right) eye/giu)).toEqual(["withhold the " + side + " eye"]);
      expect(en.match(/if dizzy, call your doctor/giu)).toHaveLength(1);
      const th = formatSig(input, "long", { locale: "th" });
      expect(th.match(/งดการให้ยาตา(?:ซ้าย|ขวา)/gu)).toEqual(["งดการให้ยาตา" + (side === "left" ? "ซ้าย" : "ขวา")]);
      expect(th.match(/ถ้าเวียนศีรษะให้โทร/gu)).toHaveLength(1);
    }
  });

  it.each(["native", "r5", "r6"] as const)("selects one timing for both site daughters in %s", view => {
    const parsed = parseSig("Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye.");
    const input = view === "native" ? parsed.meta.canonical.course!
      : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(4);
    expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
    expect(members[0].choice).toEqual(members[2].choice);
    expect(members[1].choice).toEqual(members[3].choice);
    expect(members.map(member => Boolean(member.predicate))).toEqual([false, false, true, true]);
    expect(members.map(member => member.target?.coding?.[0].code))
      .toEqual(["1290031003", "1290031003", "1290032005", "1290032005"]);
    for (const [index, clock] of ["07:30", "09:00"].entries()) {
      const choice = members[index].choice!;
      for (const painful of [false, true]) {
        const selected = { ...query, limit: 3,
          alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { "eye pain": painful, pain: painful }) };
        const due = nextDueDosesDetailed(input, selected);
        const firstDay = due.filter(dose => dose.time.startsWith("2027-01-01T"));
        expect(firstDay.map(dose => dose.time))
          .toEqual(Array(painful ? 1 : 2).fill("2027-01-01T" + clock + ":00+00:00"));
        expect(firstDay.map(dose => dose.administration.target?.coding?.[0].code))
          .toEqual(painful ? ["1290031003"] : ["1290031003", "1290032005"]);
        if (painful) expect(due.map(dose => ({
          time: dose.time, target: dose.administration.target?.coding?.[0].code
        }))).toEqual([1, 2, 3].map(day => ({
          time: "2027-01-0" + day + "T" + clock + ":00+00:00", target: "1290031003"
        })));
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: painful ? 1 : 2, unit: "drop" });
      }
    }
    for (const locale of ["en", "th"] as const) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text.match(locale === "en" ? /Choose one:/g : /เลือกอย่างใดอย่างหนึ่ง:/g)).toHaveLength(1);
      const options = q622901Alternatives(text, locale);
      expect(options).toHaveLength(2);
      for (const option of options) expectRightEyeException(option, locale);
    }
    expect(JSON.stringify(input)).toBe(saved);
  });
});


describe("a selected meal hold within a shared event list", () => {
  it.each(["native", "r5", "r6"] as const)("keeps a before-breakfast hold off the dinner remainder in %s", view => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner. Hold the before-breakfast dose if systolic BP is over 100");
    const input = view === "native" ? parsed.meta.canonical.course!
      : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = JSON.stringify(input), course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    const dinner = members.find(member => member.schedule?.recurrence?.anchors?.includes("ACV"))!;
    const breakfast = members.find(member => member.schedule?.recurrence?.anchors?.includes("ACM"))!;
    expect(breakfast.predicate).toBeDefined();
    expect(breakfast.predicate).toMatchObject({
      kind: "not", condition: { kind: "measurement", name: "sbp", operation: "gt", value: 100 }
    });
    expect(evaluateMedicationCondition(breakfast.predicate!, { sbp: 101 })).toBe(false);
    expect(evaluateMedicationCondition(breakfast.predicate!, { sbp: 99 })).toBe(true);
    expect(dinner.predicate).toBeUndefined();
    expect(dinner.patientInstruction).toBeUndefined();
    expect(dinner.syntax?.instructionGraph?.actions.some(action => action.predicate.semanticClass === "withhold-administration")).not.toBe(true);
    const rows = projectCanonicalCourse(course).fhir;
    const dinnerRow = rows.find(row => row.timing?.repeat?.when?.includes("ACV"))!;
    const breakfastRow = rows.find(row => row.timing?.repeat?.when?.includes("ACM"))!;
    for (const locale of ["en", "th"] as const) {
      expect(formatSig(dinnerRow, "long", { locale, realizationMode: "normalized" })).not.toMatch(/hold|100|งด|เว้นแต่/i);
      expect(formatSig(breakfastRow, "long", { locale, realizationMode: "normalized" })).toContain("100");
      const breakfastPreview = formatSig(breakfastRow, "long", { locale, realizationMode: "normalized" });
      expect.soft(breakfastPreview).toMatch(locale === "en"
        ? /\bunless\s+(?:SBP|systolic BP)\s*(?:>\s*|(?:is\s+)?(?:over|greater than)\s+)100(?:\.0+)?\b(?![.,]\d)/iu
        : /เว้นแต่\s*SBP\s*>\s*100(?:\.0+)?\b(?![.,]\d)/u);
    }
    expect(JSON.stringify(input)).toBe(saved);
  });
});

function expectBothEarlyMeals(option: string, locale: "en" | "th") {
  if (locale === "th") expect(option).not.toMatch(/(?:พร้อม|ระหว่าง)(?:กับ)?\s*อาหาร(?:เช้า|เย็น)/u);
  // A coordinated pair can share one offset or repeat it at each meal.
  expect(option).toMatch(locale === "en"
    ? /(?<![\d.])30\s+minutes\s+before\s+breakfast\s+and\s+(?:30\s+minutes\s+before\s+)?dinner\.?$/iu
    : /ก่อนอาหารเช้า\s*(?:(?<![\d.])30\s*นาที\s*และ\s*ก่อนอาหารเย็น|และ\s*อาหารเย็น)\s*30\s*นาที\.?$/u);
}

function expectMealDose(text: string, options: readonly string[], locale: "en" | "th") {
  const prefix = text.split(locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ")[0];
  for (const option of options) {
    const dose = (prefix + " " + option).trim();
    expect(dose).toMatch(locale === "en"
      ? /^take\s+1\s+tablet\b/iu : /^รับประทาน(?:ครั้งละ)?\s*1\s*เม็ด/u);
    expect(dose).not.toMatch(locale === "en"
      ? /\b(?:not|no|omit|skip|hold|except|without|avoid|never|withhold)\b|n['’]t\b/iu : /ไม่|งด|ห้าม|เว้น|อย่า/u);
  }
}

describe("FULL6203855486 shared unmeasured and measured meal alternatives", () => {
  it.each(["native", "r5", "r6"] as const)("keeps breakfast and dinner together in each branch in %s", view => {
    const source = "Take 1 tablet with or 30 minutes before breakfast and dinner";
    const parsed = parseSig(source);
    const input = view === "native" ? parsed.meta.canonical.course!
      : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members.map(member => member.amounts[0].quantity)).toEqual([
      expect.objectContaining({ value: 1, unit: "tab" }), expect.objectContaining({ value: 1, unit: "tab" })
    ]);
    expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["CM", "CV"], ["ACM", "ACV"]]);
    expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([undefined, 30]);
    expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
    expect(() => nextDueDosesDetailed(input, { ...query, eventClock: { CM: "08:00", CV: "18:00" } })).toThrow();
    for (const [index, times] of [["08:00", "18:00"], ["07:30", "17:30"]].entries()) {
      const choice = members[index].choice!;
      const options = { ...query, eventClock: { CM: "08:00", CV: "18:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(input, options).map(dose => dose.time))
        .toEqual(times.map(time => "2027-01-01T" + time + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    for (const locale of ["en", "th"] as const) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text).toContain(locale === "en" ? "breakfast" : "อาหารเช้า");
      expect(text).toContain(locale === "en" ? "dinner" : "อาหารเย็น");
      const alternatives = q622901Alternatives(text, locale);
      expect(alternatives).toHaveLength(2);
      expectMealDose(text, alternatives, locale);
      expectBothEarlyMeals(alternatives[1], locale);
    }
    expect(course.instruction).toBe(source);
    expect(JSON.stringify(input)).toBe(before);
  });
});


describe("FULL621167 nested shared allowance", () => {
  it.each(["native", "r5", "r6"] as const)(
    "labels one shared allowance across a mixed nested event choice in %s", view => {
      const shared = { url: "urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count", extension: [
        { url: "groupId", valueString: "shared-three" }, { url: "count", valueInteger: 3 }
      ] };
      const member = (id: string, when: string, branch: string, nested?: string, shares = false, count?: number) => {
        const row = {
          id, method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: { repeat: { when: [when], ...(count === undefined ? {} : { count }),
            ...(shares ? { extension: [fresh(shared)] } : {}) } }
        };
        setDosageAlternativeChoice(row, { groupId: "dose-plan", branchId: branch,
          nested: nested ? { groupId: "event-plan", branchId: nested } : undefined });
        return row;
      };
      const wire = { step: [{ component: [
        member("bedtime", "HS", "A", undefined, true),
        member("independent", "ACM", "A", "one", false, 1),
        member("participating", "PCM", "A", "shared", true),
        member("other-plan", "MORN", "B")
      ] }] } as FhirR6DosageInstruction;
      const input = view === "native" ? importCanonicalCourse(wire)
        : view === "r5" ? fresh(toFhirR5Dosages(wire)) : fresh(wire);
      const relative = (value: number) => ({
        contextCode: { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] },
        offsetDuration: { value, code: "d", unit: "d" }
      });
      const repeated = { step: [{ ...wire.step![0], count: 2, start: relative(0), end: relative(3) }] };
      const repeatInput = view === "native" ? importCanonicalCourse(repeated)
        : view === "r5" ? fresh(toFhirR5Dosages(repeated)) : fresh(repeated);
      const repeatBefore = JSON.stringify(repeatInput);
      expect(importCanonicalCourse(repeatInput).stages[0].count).toBe(2);
      const saved = JSON.stringify(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members[0].schedule?.recurrence?.sharedCount).toEqual({ groupId: "shared-three", count: 3 });
      expect(members[1].schedule?.recurrence?.count).toBe(1);
      expect(members[1].schedule?.recurrence?.sharedCount).toBeUndefined();
      expect(members[2].schedule?.recurrence?.sharedCount).toEqual(members[0].schedule?.recurrence?.sharedCount);
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(en.match(/a total of 3 administrations/g)).toHaveLength(1);
        expect(th.match(/ให้ยา 3 ครั้งรวมทั้งชุด/g)).toHaveLength(1);
        expect(en).toContain(style === "short" ? "x1" : "once only");
        expect(th).toContain(style === "short" ? "x1" : "ครั้งเดียว");
        // The shared label identifies exactly bedtime and the participating arm.
        expect(en.match(/\(1\)/g)).toHaveLength(3);
        expect(th.match(/\(1\)/g)).toHaveLength(3);
        const enPrefix = style === "short" ? "1 tab " : "Take 1 tablet ";
        const thPrefix = style === "short" ? "1 เม็ด " : "รับประทานครั้งละ 1 เม็ด ";
        expect(en).toContain("(1) " + enPrefix + (style === "short" ? "HS" : "at bedtime"));
        expect(en).toContain("(1) " + enPrefix + (style === "short" ? "PCM" : "after breakfast"));
        expect(en).not.toContain("(1) " + enPrefix + (style === "short" ? "ACM" : "before breakfast"));
        expect(th).toContain("(1) " + thPrefix + "ก่อนนอน");
        expect(th).toContain("(1) " + thPrefix + "หลังอาหารเช้า");
        expect(th).not.toContain("(1) " + thPrefix + "ก่อนอาหารเช้า");
        for (const locale of ["en", "th"]) {
          const text = formatSig(repeatInput, style, { locale, realizationMode: "normalized" });
          expect(text.match(locale === "th" ? /ให้ยา 3 ครั้งรวมทั้งชุด/g : /a total of 3 administrations/g)).toHaveLength(1);
          expect(text.match(/\(1\)/g)).toHaveLength(3);
          expect(text).toContain(style === "short" ? "x1" : locale === "th" ? "ครั้งเดียว" : "once only");
        }
      }
      for (const branch of ["one", "shared"]) {
        const options = {
          ...query, limit: 6, eventClock: { CM: "08:00", HS: "22:00" },
          alternativeChoices: { "dose-plan": "A", "event-plan": branch }
        };
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual(branch === "one"
          ? ["2027-01-01T08:00:00+00:00", "2027-01-01T22:00:00+00:00",
              "2027-01-02T22:00:00+00:00", "2027-01-03T22:00:00+00:00"]
          : ["2027-01-01T08:00:00+00:00", "2027-01-01T22:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: "d" }))
          .toMatchObject({ totalUnits: branch === "one" ? 4 : 3, unit: "tab" });
        if (branch === "shared") {
          expect(calculateTotalUnits({ dosage: repeatInput, ...options, durationValue: 6, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 6, unit: "tab" });
        }
      }
      expect(JSON.stringify(repeatInput)).toBe(repeatBefore);
      expect(JSON.stringify(input)).toBe(saved);
    });
});


describe("FULL621388 complete recurrence and governor ownership", () => {
  const nightOptions = { instructionConceptMap: {
    "night feed": { code: "night-feed", display: "night feed", role: AdviceArgumentRole.MealState }
  } };

  it.each(["", " if systolic BP is over 100"])("keeps a complete ordinary counted meal nominal%s", suffix => {
    const source = "Take 1 tablet once every night feed" + suffix;
    const parsed = parseSig(source, nightOptions), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(members[0].schedule?.recurrence?.period).toBeUndefined();
      expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
      if (suffix) expect(members[0].predicate).toMatchObject({
        kind: "measurement", name: "sbp", operation: "gt", value: 100
      });
      else expect(members[0].predicate).toBeUndefined();
      const selected = { ...query, eventClock: { NIGHT: "22:00" },
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { sbp: 101 }) };
      expect(nextDueDosesDetailed(input, selected)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...selected, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/no executable frequency/);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.toLowerCase()).toContain("once every night feed");
        if (suffix) expect(text).toMatch(
          /(?:if|when|ถ้า|หาก|เมื่อ)[^.]*?(?:systolic\s+(?:BP|blood pressure)|SBP|ความดัน[^.]*ตัวบน)[^.]*?(?:>|over|above|มากกว่า|สูงกว่า)\s*100/iu);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("retains the ordinary unqualified counted night cadence", () => {
    const parsed = parseSig("Take 1 tablet once every night", nightOptions);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input), saved = JSON.stringify(input);
      expect(course.stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ frequency: 1, period: 1, periodUnit: "d", anchors: ["NIGHT"] });
      const selected = { ...query, eventClock: { NIGHT: "22:00" } };
      expect(nextDueDosesDetailed(input, selected).map(dose => dose.time))
        .toEqual(["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([
    { timing: "30 minutes before or 1 hour after breakfast, and before dinner", dinner: "ACV",
      breakfast: ["ACM", "PCM"], times: ["07:30", "09:00"] },
    { timing: "30 minutes before or 1 hour after breakfast, and after dinner", dinner: "PCV",
      breakfast: ["ACM", "PCM"], times: ["07:30", "09:00"] },
    { timing: "30 minutes or 1 hour before breakfast, and before dinner", dinner: "ACV",
      breakfast: ["ACM", "ACM"], times: ["07:30", "07:00"] }
  ])("keeps the overt dinner governor outside the offset choice: $timing", fixture => {
    const source = "Take 1 tablet " + fixture.timing, parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const alternatives = members.filter(member => member.choice);
      const independent = members.filter(member => !member.choice);
      expect(alternatives).toHaveLength(2);
      expect(alternatives.map(member => member.schedule?.recurrence?.anchors))
        .toEqual(fixture.breakfast.map(anchor => [anchor]));
      expect(alternatives.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      expect(new Set(alternatives.map(member => member.choice!.groupId)).size).toBe(1);
      expect(new Set(alternatives.map(member => member.choice!.branchId)).size).toBe(2);
      expect(independent).toHaveLength(1);
      expect(independent[0].schedule?.recurrence?.anchors).toEqual([fixture.dinner]);
      expect(independent[0].schedule?.recurrence?.offset).toBeUndefined();
      expect(members.every(member => member.amounts[0].quantity?.value === 1 &&
        member.amounts[0].quantity?.unit === "tab")).toBe(true);
      for (const [index, clock] of fixture.times.entries()) {
        const choice = alternatives[index].choice!;
        const selected = { ...query, limit: 4, eventClock: { CM: "08:00", CV: "18:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(input, selected).map(dose => dose.time)).toEqual([
          "2027-01-01T" + clock + ":00+00:00", "2027-01-01T18:00:00+00:00",
          "2027-01-02T" + clock + ":00+00:00", "2027-01-02T18:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 8, unit: "tab" });
      }
      for (const style of ["short", "long"] as const) {
        expect(formatSig(input, style, { locale: "en", realizationMode: "normalized" }))
          .not.toMatch(/(?:30 minutes|1 hour) (?:before|after) dinner/);
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
          .not.toMatch(/(?:ก่อน|หลัง)อาหารเย็น (?:30 นาที|1 ชั่วโมง)/);
        expect(formatSig(input, style, { locale: "en", realizationMode: "normalized" }))
          .toMatch(fixture.dinner === "ACV" ? /(?:\bACV\b|\bbefore dinner\b)/iu : /(?:\bPCV\b|\bafter dinner\b)/iu);
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
          .toContain(fixture.dinner === "ACV" ? "ก่อนอาหารเย็น" : "หลังอาหารเย็น");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([
    { onset: "2 hours later", suffix: "", count: 1 },
    { onset: "2 hours later", suffix: " for 3 doses", count: 3 },
    { onset: "the next day", suffix: " for 3 doses", count: 3 }
  ])(
    "retains the finite count when the previous timing remains unresolved: $onset $count", ({ onset, suffix, count }) => {
      const source = "Take 1 tablet now, then take 2 tablets " + onset + " at the same times" + suffix;
      const parsed = parseSig(source);
      expect(parsed.meta.canonical.clauses[1].schedule).toMatchObject({ timingReference: "previous", count });
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const saved = JSON.stringify(input), course = importCanonicalCourse(input), successor = course.stages[1].administrations[0];
        expect(successor.amounts[0].quantity).toMatchObject({ value: 2, unit: "tab" });
        expect(successor.schedule?.recurrence?.count).toBe(count);
        expect(successor.schedule?.recurrence?.anchors).toBeUndefined();
        expect(successor.schedule?.recurrence?.clocks).toBeUndefined();
        const due = nextDueDosesDetailed(input, { ...query, limit: 6 });
        expect(due.filter(dose => dose.administration.amounts[0].quantity?.value === 2).length).toBeLessThanOrEqual(count);
        if (onset === "2 hours later") {
          expect(due.filter(dose => dose.administration.amounts[0].quantity?.value === 2).map(dose => dose.time))
            .toEqual(["2027-01-01T02:00:00+00:00"]);
          expect(successor.delayMinutes).toBe(120);
          expect(successor.schedule?.recurrence?.frequency).toBeUndefined();
          expect(successor.schedule?.recurrence?.period).toBeUndefined();
          expect(nextDueDosesDetailed(input, { ...query, from: "2027-01-01T03:00:00Z", limit: 6 })
            .filter(dose => dose.administration.amounts[0].quantity?.value === 2)).toEqual([]);
        }
        if (onset === "the next day") {
          expect(course.stages[1].start).toMatchObject({
            anchor: "treatment-day-start", displacement: { value: 1, unit: FhirPeriodUnit.Day }
          });
          expect(successor.schedule?.recurrence?.frequency).toBeUndefined();
          expect(successor.schedule?.recurrence?.period).toBeUndefined();
          const successorDoses = due.filter(dose => dose.administration.amounts[0].quantity?.value === 2);
          expect(successorDoses.length).toBeLessThanOrEqual(1);
          for (const dose of successorDoses)
            expect(Date.parse(dose.time)).toBeGreaterThanOrEqual(Date.parse("2027-01-02T00:00:00Z"));
          if (successorDoses.length) expect(nextDueDosesDetailed(input, {
            ...query, from: new Date(Date.parse(successorDoses[0].time) + 1).toISOString(), limit: 6
          }).filter(dose => dose.administration.amounts[0].quantity?.value === 2)).toEqual([]);
        }
        if (count === 1) {
          expect(successor.delayMinutes).toBe(120);
          expect(due.map(dose => ({
            time: dose.time, value: dose.administration.amounts[0].quantity?.value,
            unit: dose.administration.amounts[0].quantity?.unit
          }))).toEqual([
            { time: "2027-01-01T00:00:00+00:00", value: 1, unit: "tab" },
            { time: "2027-01-01T02:00:00+00:00", value: 2, unit: "tab" }
          ]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: 3, unit: "tab" });
        }
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("At the same times");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("at the same times");
        if (count === 3) for (const locale of ["en", "th"]) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect.soft(text).toMatch(locale === "en"
            ? /\btake\s+(?<![\d.])2\s+tablets\b[^.;]*(?:\bfor 3 doses\b|\b3 times\b)/iu
            : /รับประทาน(?:ครั้งละ)?\s*(?<![\d.])2\s*เม็ด[^.;]*จำนวน\s*3\s*ครั้ง/u);
        }
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(saved);
      }
    });

  it("lets actual inherited clocks replace the implicit successor count", () => {
    const source = "Take 1 tablet at 8 am and 8 pm for 2 days, then take 2 tablets the next day at the same times";
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[1].schedule?.timingReference).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[1].administrations[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
      expect(course.stages[1].administrations[0].schedule?.recurrence?.count).toBeUndefined();
      const selected = { ...query, limit: 6 };
      expect(nextDueDosesDetailed(input, selected).map(dose => ({
        time: dose.time, value: dose.administration.amounts[0].quantity?.value
      }))).toEqual([1, 2, 3].flatMap(day => ["08:00", "20:00"].map(clock => ({
        time: "2027-01-0" + day + "T" + clock + ":00+00:00", value: day === 3 ? 2 : 1
      }))));
      expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 8, unit: "tab" });
      // NEXT retains its ordinary one-day window after the inherited clocks
      // replace the implicit one-dose count; the query limit is not that end.
      expect(nextDueDosesDetailed(input, {
        ...selected, from: "2027-01-04T00:00:00Z", limit: 6
      })).toEqual([]);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});

describe("FULL621954 complete event choices and selective successor clocks", () => {
  it("keeps the complete authored event list when the two relations accept different extents", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and bedtime";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("30 minutes before or 1 hour after breakfast and bedtime");
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it.each([false, true])("retains remaining event alternatives after replacing only the clock, choices %s", choices => {
    const source = "Take 1 tablet " +
      (choices ? "30 minutes before or 60 minutes after breakfast at " : "at ") +
      "20:00 for 7 days, then increase only the 20:00 dose to 2 tablets for 7 days.";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const branchMembers = course.stages[0].administrations.filter(member => member.choice);
      expect(Boolean(branchMembers.length)).toBe(choices);
      expect(branchMembers).toHaveLength(choices ? 2 : 0);
      if (choices) {
        expect(new Set(branchMembers.map(member => member.choice!.branchId)).size).toBe(2);
        expect(new Set(branchMembers.map(member => member.choice!.groupId)).size).toBe(1);
        const successorChoices = course.stages[1].administrations.filter(member => member.choice);
        expect(successorChoices).toHaveLength(2);
        expect(successorChoices.map(member => member.choice)).toEqual(branchMembers.map(member => member.choice));
      }
      const branches = choices ? branchMembers : [undefined];
      for (const [index, member] of branches.entries()) {
        const choice = member?.choice;
        const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", eventClock: { CM: "08:00" },
          ...(choice ? { alternativeChoices: { [choice.groupId]: choice.branchId } } : {}) };
        for (const [day, clockAmount] of [[1, 1], [8, 2]] as const) {
          const due = nextDueDosesDetailed(input, { ...options, from: "2027-01-0" + day + "T00:00:00Z", limit: 6 })
            .filter(value => value.time.startsWith("2027-01-0" + day));
          expect(due.map(value => ({ clock: value.time.slice(11, 16), amount: value.administration.amounts[0].quantity?.value })))
            .toEqual([...(choices ? [{ clock: index === 0 ? "07:30" : "09:00", amount: 1 }] : []),
              { clock: "20:00", amount: clockAmount }]);
        }
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: choices ? 35 : 21, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


import { quantityFirstEventOffsetRule as q622901QuantityFirst } from "../src/hpsg/rules/timing-rules";
import { ParserState as Q622901ParserState } from "../src/parser-state";
import { tokenize as q622901Tokenize } from "../src/parser";
import type { HpsgClauseContext as Q622901Context } from "../src/hpsg/rule-context";

function q622901Views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
}
function expectRightEyeException(option: string, locale: "en" | "th") {
  expect(option).toMatch(locale === "en"
    ? /right eye[^.;\n]*\bunless\s+(?:eye pain|pain in (?:the )?eye)(?=\s*(?:[.;)]|$))/iu
    : /ตาขวา[^.;\n]*เว้นแต่\s*ปวดตา(?=\s*(?:[.;)]|$))/u);
}

function q622901Alternatives(text: string, locale: "en" | "th") {
  const prefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
  expect(text.split(prefix)).toHaveLength(2);
  return text.split(prefix)[1].split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
}

describe("FULL622901 complete timing and successor owners", () => {
  it("B02 keeps the second shared quantity off the independently governed dinner", () => {
    const source = "Take 1 tablet 30 minutes or 1 hour before breakfast, and after dinner";
    const tokens = q622901Tokenize(source);
    const context = { state: new Q622901ParserState(source, tokens), tokens, limit: tokens.length,
      dateSpans: [], clinicalCache: {}, deps: {} } as Q622901Context;
    const signs = tokens.flatMap((_, index) => q622901QuantityFirst().match(context, index));
    const shared = signs.find(sign => sign.synsem.head.schedule?.eventAlternatives?.length === 2);
    expect(shared).toBeDefined();
    expect(shared!.synsem.head.schedule!.eventAlternatives).toEqual([
      { when: ["ACM"], offset: 30 }, { when: ["ACM"], offset: 60 }
    ]);
    expect(signs.some(sign => sign.synsem.head.schedule?.offset === 60 &&
      sign.synsem.head.schedule?.when?.some(event => event === "PCV"))).toBe(false);
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of q622901Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const alternatives = members.filter(member => member.choice), independent = members.filter(member => !member.choice);
      expect(alternatives).toHaveLength(2); expect(independent).toHaveLength(1);
      expect(alternatives.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["ACM"]]);
      expect(alternatives.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      expect(independent[0].schedule?.recurrence?.anchors).toEqual(["PCV"]);
      expect(independent[0].schedule?.recurrence?.offset).toBeUndefined();
      for (const [index, clock] of ["07:30", "07:00"].entries()) {
        const choice = alternatives[index].choice!;
        const options = { ...query, limit: 4, eventClock: { CM: "08:00", CV: "18:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(input, options).map(item => item.time)).toEqual([1, 2].flatMap(day => [
          "2027-01-0" + day + "T" + clock + ":00+00:00", "2027-01-0" + day + "T18:00:00+00:00"
        ]));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 8, unit: "tab" });
      }
      expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
    const standalone = parseSig("Take 1 tablet 1 hour before breakfast"), standaloneBefore = structuredClone(standalone);
    for (const input of q622901Views(standalone)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offset: 60 });
      expect(members[0].choice).toBeUndefined();
      expect(nextDueDosesDetailed(input, query).map(item => item.time))
        .toEqual(["2027-01-01T07:00:00+00:00", "2027-01-02T07:00:00+00:00"]);
      expect(input).toStrictEqual(before);
    }
    expect(standalone).toStrictEqual(standaloneBefore);
  });

  it("B03 retains the complete unmeasured alternative when event extents differ", () => {
    const source = "Take 1 tablet before or after breakfast and bedtime";
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of q622901Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].choice).toBeUndefined();
      expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      expect(members[0].schedule?.recurrence?.clocks ?? []).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("before or after breakfast and bedtime");
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/frequency|timing|schedule/iu);
      expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("B18 retains With and Before wording in the corresponding complete meal options", () => {
    const source = "Take 1 tablet with or 30 minutes before breakfast and dinner";
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of q622901Views(parsed)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["CM", "CV"], ["ACM", "ACV"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([undefined, 30]);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const alternatives = q622901Alternatives(text, locale);
        expect(alternatives).toHaveLength(2);
        expectMealDose(text, alternatives, locale);
        for (const option of alternatives) {
          expect(option.match(locale === "en" ? /\bbreakfast\b/giu : /อาหารเช้า/gu)).toHaveLength(1);
          expect(option.match(locale === "en" ? /\bdinner\b/giu : /อาหารเย็น/gu)).toHaveLength(1);
        }
        expect(alternatives[0]).toMatch(locale === "en"
          ? /\bwith\s+breakfast(?:\s+and\s+(?:with\s+)?|[.;]\s*Take\s+1\s+tablet\s+(?:orally\s+)?with\s+)dinner\b/iu
          : /(?:พร้อม|ระหว่าง)(?:กับ)?อาหารเช้า\s*(?:และ|[;,])\s*(?:รับประทานครั้งละ\s*1\s*เม็ด\s*)?(?:(?:พร้อม|ระหว่าง)(?:กับ)?)?อาหารเย็น/u);
        expect(alternatives[0]).not.toMatch(locale === "en"
          ? /\b(?:not|no|omit|skip|except|without|avoid)\b|n['’]t\b/iu : /ไม่|งด|ห้าม|เว้น/u);
        expect(alternatives[0]).not.toMatch(locale === "en" ? /\b(?:before|after)\b/iu : /ก่อน|หลัง/u);
        expect(alternatives[0]).not.toMatch(/\d+\s*(?:นาที|ชั่วโมง|minutes?\b|hours?\b)/iu);
        const choicePrefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
        for (const option of alternatives) {
          const doseScope = text.split(choicePrefix)[0] + " " + option;
          const amounts = [...doseScope.matchAll(locale === "en"
            ? /(?<![\d.])(\d+(?:\.\d+)?)\s+tablets?\b/giu : /(?<![\d.])(\d+(?:\.\d+)?)\s*เม็ด/gu)];
          expect(amounts.length).toBeGreaterThan(0);
          expect(amounts.map(match => Number(match[1]))).toEqual(amounts.map(() => 1));
        }
        expectBothEarlyMeals(alternatives[1], locale);
        expect(alternatives[1]).not.toMatch(locale === "en" ? /\b(?:after|with)\s+(?:breakfast|dinner)\b/iu : /หลังอาหาร(?:เช้า|เย็น)/u);
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("B21 retains the right-eye exception inside each complete timing option", () => {
    const source = "Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye.";
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of q622901Views(parsed)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(4);
      expect(members.map(member => Boolean(member.predicate))).toEqual([false, false, true, true]);
      expect(members.map(member => member.target?.coding?.[0].code))
        .toEqual(["1290031003", "1290031003", "1290032005", "1290032005"]);
      for (const locale of ["en", "th"] as const) {
        const alternatives = q622901Alternatives(formatSig(input, "long", { locale, realizationMode: "normalized" }), locale);
        expect(alternatives).toHaveLength(2);
        for (const [index, option] of alternatives.entries()) {
          const timing = locale === "en"
            ? index === 0 ? /(?<![\d.])30 minutes before breakfast\b/iu : /(?<![\d.])(?:60 minutes|1 hour) after breakfast\b/iu
            : index === 0 ? /ก่อนอาหารเช้า\s*30\s*นาที(?!\s*\d)/u
              : /หลังอาหารเช้า\s*(?:60\s*นาที|1\s*ชั่วโมง)(?!\s*\d)/u;
          // Check each instillation, not an eye mentioned only in a withholding clause.
          const directions = option.split(/[.;,\n]/u)
            .map(clause => clause.trim().replace(/^\(\s*/u, ""))
            .filter(clause => locale === "en" ? /\bInstill\b/iu.test(clause) : clause.includes("หยอด"));
          if (directions.length === 1) {
            // A joint direction cannot put an unqualified exception on both eyes.
            expect(directions[0]).not.toMatch(locale === "en" ? /\bunless\b/iu : /เว้นแต่/u);
            expect(directions[0]).toMatch(locale === "en"
              ? /\bleft eye and (?:the )?right eye\b/iu : /ตาซ้าย\s*ครั้งละ\s*1\s*หยด[^.;,\n]*และ\s*ตาขวา/u);
          } else {
            expect(directions).toHaveLength(2);
            expect(directions[1]).toMatch(locale === "en"
              ? /^Instill\s+1\s+drop\b[^.;,\n]*\bright eye\b/iu : /^หยอดตาขวา\s*ครั้งละ\s*1\s*หยด/u);
          }
          for (const direction of directions) {
            expect(direction).toMatch(locale === "en" ? /^Instill\b/iu : /^หยอด/u);
            expect(direction.match(locale === "en" ? /\bdrops?\b/giu : /หยด/gu)).toHaveLength(1);
            expect(direction).toMatch(timing);
            expect(direction.match(locale === "en" ? /\bbreakfast\b/giu : /อาหารเช้า/gu)).toHaveLength(1);
          }
          expect(option).toMatch(locale === "en"
            ? /\bInstill\s+1\s+drop\b[^.;\n]*\bleft eye\b/iu : /หยอดตาซ้าย\s*ครั้งละ\s*1\s*หยด/u);
          expect(option).not.toMatch(locale === "en"
            ? /\b(?:unless|if|except|omit|skip|withhold|not|don['’]t|never)\b[^.;\n]*\bleft eye\b/iu
            : /(?:เว้นแต่|ถ้า|หาก|งด|ห้าม|ไม่|อย่า\s*หยอด)[^.;\n]*ตาซ้าย/u);
          expect(option.match(locale === "en" ? /\bunless\b/giu : /เว้นแต่/gu)).toHaveLength(1);
          const left = option.match(locale === "en"
            ? /left eye(?:(?!right eye|[.;\n]).)*/iu : /ตาซ้าย(?:(?!ตาขวา|[.;\n]).)*/u)?.[0];
          expect(left).not.toMatch(locale === "en" ? /\b(?:unless|if|except|omit|skip|withhold|pain|not|don['’]t|never)\b/iu
            : /เว้นแต่|ถ้า|หาก|งด|ห้าม|ไม่|อย่า\s*หยอด|ปวดตา/u);
          expectRightEyeException(option, locale);
        }
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("O02 preserves the breakfast options while replacing only the bedtime dose", () => {
    const source = "1 tablet 30 minutes before or 1 hour after breakfast at bedtime for 7 days, then increase only the bedtime dose to 2 tablets for 7 days";
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of q622901Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const first = course.stages[0].administrations.filter(member => member.choice);
      const next = course.stages[1].administrations.filter(member => member.choice);
      expect(first).toHaveLength(2); expect(next).toHaveLength(2);
      expect(next.map(member => member.choice)).toEqual(first.map(member => member.choice));
      expect(next.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
      expect(next.map(member => member.amounts[0].quantity?.value)).toEqual([1, 1]);
      for (const [index, member] of first.entries()) {
        const choice = member.choice!;
        const options = { ...query, limit: 6, eventClock: { CM: "08:00", HS: "22:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        for (const [day, bedtimeAmount] of [[1, 1], [8, 2]] as const) {
          const due = nextDueDosesDetailed(input, { ...options, from: "2027-01-0" + day + "T00:00:00Z" })
            .filter(item => item.time.startsWith("2027-01-0" + day + "T"));
          expect(due.map(item => ({ clock: item.time.slice(11, 16), amount: item.administration.amounts[0].quantity?.value })))
            .toEqual([{ clock: index ? "09:00" : "07:30", amount: 1 }, { clock: "22:00", amount: bedtimeAmount }]);
        }
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 35, unit: "tab" });
      }
      expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});


const sharedEventClockQuery = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 4, eventClock: { C: "08:00", PC: "09:00", CM: "08:00", HS: "22:00" }
};

describe("FULL6267172150 registered event and cadence ownership", () => {
  it("I01 retains the integrated registered meal alternatives and independent advice controls", () => {
    const parsed = parseSig("Take 1 tablet daily with or after meals"), original = structuredClone(parsed);
    expect(parsed.meta.canonical.clauses[0].additionalInstructions)
      .toContainEqual(expect.objectContaining({ coding: expect.objectContaining({ code: "311504000" }) }));
    for (const input of q626717Views(parsed)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["C"], ["PC"]]);
      expect(members.map(member => member.amounts[0].quantity)).toMatchObject([{ value: 1, unit: "tab" }, { value: 1, unit: "tab" }]);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      for (const [index, clock] of ["08:00", "09:00"].entries()) {
        const choice = members[index].choice!;
        const options = { ...sharedEventClockQuery, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual(
          [1, 2, 3, 4].map(day => "2027-01-0" + day + "T" + clock + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Choose one:"); expect(en).toMatch(/\sor\s/u);
      expect(th).toContain("เลือกอย่างใดอย่างหนึ่ง:"); expect(th).toContain("หรือ");
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);

    const separate = parseSig("Take 1 tablet daily. With or after food"), savedSeparate = structuredClone(separate);
    for (const input of q626717Views(separate)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].choice).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally once daily. With or after food.");
      expect(input).toStrictEqual(before);
    }
    expect(separate).toStrictEqual(savedSeparate);
    const nonOral = parseSig("Take 1 tablet sublingually with or after food"), savedNonOral = structuredClone(nonOral);
    for (const input of q626717Views(nonOral)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
      for (const member of members) expect(member.route?.coding?.[0]?.code).toBe("37839007");
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("sublingually");
      expect(text).toContain("With or after food");
      expect(text).not.toContain("Take with or after food");
      expect(input).toStrictEqual(before);
    }
    expect(nonOral).toStrictEqual(savedNonOral);
  });

  it("I12 partitions the complete breakfast choice and bedtime cadence without inventing another meal dose", () => {
    const sources = [
      "Take 1 tablet twice daily, 30 minutes before or 1 hour after breakfast, and at bedtime",
      "Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime"
    ];
    for (const [sourceIndex, source] of sources.entries()) {
      const parsed = parseSig(source), original = structuredClone(parsed);
      for (const input of q626717Views(parsed)) {
        const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(3);
        expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["HS"], ["ACM"], ["PCM"]]);
        expect(members.map(member => member.amounts[0].quantity)).toMatchObject(
          [{ value: 1, unit: "tab" }, { value: 1, unit: "tab" }, { value: 1, unit: "tab" }]);
        expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([undefined, 30, 60]);
        if (sourceIndex === 0) {
          for (const member of members) expect(member.schedule?.recurrence)
            .toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
        }
        expect(members[0].choice).toBeUndefined();
        const choices = members.filter(member => member.choice);
        expect(choices).toHaveLength(2);
        expect(choices[0].choice?.groupId).toBe(choices[1].choice?.groupId);
        expect(choices[0].choice?.branchId).not.toBe(choices[1].choice?.branchId);
        for (const [index, clock] of ["07:30", "09:00"].entries()) {
          const choice = choices[index].choice!;
          const options = { ...sharedEventClockQuery, alternativeChoices: { [choice.groupId]: choice.branchId } };
          expect(nextDueDosesDetailed(input, options).map(dose => ({
            time: dose.time, amount: dose.administration.amounts[0].quantity?.value
          }))).toEqual([1, 2].flatMap(day => [
            { time: "2027-01-0" + day + "T" + clock + ":00+00:00", amount: 1 },
            { time: "2027-01-0" + day + "T22:00:00+00:00", amount: 1 }
          ]));
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: 4, unit: "tab" });
        }
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
    const unresolved = parseSig("Take 1 tablet twice daily before breakfast"), original = structuredClone(unresolved);
    for (const input of q626717Views(unresolved)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, anchors: ["ACM"] });
      expect(() => nextDueDosesDetailed(input, sharedEventClockQuery)).toThrow(/available times at the named meal/u);
      expect(() => calculateTotalUnits({ dosage: input, ...sharedEventClockQuery, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/available times at the named meal/u);
      expect(input).toStrictEqual(before);
    }
    expect(unresolved).toStrictEqual(original);
  });
});


describe("FULL6288888445 restricted event and advice ownership", () => {
  it("I10 preserves one breakfast choice per day through the bedtime-only dose increase", () => {
    const source = "Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at bedtime for 7 days, " +
      "then increase only the bedtime dose to 2 tablets for 7 days";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of q622901Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const choices = course.stages.map(stage => stage.administrations.filter(member => member.choice));
      expect(choices[1].map(m => m.choice)).toEqual(choices[0].map(m => m.choice));
      for (const [index, stage] of course.stages.entries()) {
        expect(stage.administrations).toHaveLength(3);
        expect(choices[index].map(m => m.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
        expect(choices[index].map(m => m.schedule?.recurrence?.offset)).toEqual([30, 60]);
        expect(new Set(choices[index].map(m => m.choice!.groupId)).size).toBe(1);
        expect(new Set(choices[index].map(m => m.choice!.branchId)).size).toBe(2);
        const bedtime = stage.administrations.find(m => !m.choice)!;
        expect(bedtime.schedule?.recurrence?.anchors).toEqual(["HS"]);
        for (const member of stage.administrations) {
          expect(member.amounts[0].quantity).toMatchObject({
            value: member === bedtime && index === 1 ? 2 : 1, unit: "tab"
          });
          expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
        }
      }
      for (const [index, member] of choices[0].entries()) {
        const choice = member.choice!, options = { ...query, limit: 30, eventClock: { CM: "08:00", HS: "22:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const due = nextDueDosesDetailed(input, options);
        expect(due.map(item => [item.time, item.administration.amounts[0].quantity?.value]))
          .toEqual(Array.from({ length: 14 }, (_, i) => {
            const day = "2027-01-" + String(i + 1).padStart(2, "0") + "T";
            return [[day + (index ? "09:00" : "07:30") + ":00+00:00", 1], [day + "22:00:00+00:00", i < 7 ? 1 : 2]];
          }).flat());
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 35, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it("B11 retains the original swallowing span at the local action position after a selective hold", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. " +
      "Hold the before-breakfast dose if systolic BP is over 100. Swallow whole.";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of q622901Views(parsed)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
      expect(members.map(member => Boolean(member.predicate))).toEqual([true, false]);
      for (const [index, member] of members.entries()) {
        const graph = member.syntax!.instructionGraph!;
        expect(graph.actions.some(a => a.predicate.semanticClass === "withhold-administration")).toBe(index === 0);
        const action = graph.actions.find(a => a.predicate.lemma === "swallow")!;
        expect(action.span.start).toBe(source.indexOf("Swallow whole"));
        expect(source.slice(action.span.start, action.span.end)).toMatch(/^Swallow whole\.?$/u);
        expect(action.sourceText).toBe(source.slice(action.span.start, action.span.end));
        expect(graph.actions.map(a => a.sequenceIndex)).toEqual(graph.actions.map((_, i) => i));
        const choice = member.choice!;
        for (const sbp of [100, 101]) {
          const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { sbp }) };
          const allowed = index === 1 || sbp === 100;
          expect(nextDueDosesDetailed(input, options).map(item => item.time)).toEqual(allowed
            ? [1, 2].map(d => "2027-01-0" + d + "T" + (index ? "09:00" : "07:30") + ":00+00:00") : []);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
            .toMatchObject({ totalUnits: allowed ? 1 : 0, unit: "tab" });
        }
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});

describe("Guarded action choices and bounded treatment courses", () => {
  function orders(source: string) {
    const parsed = parseSig(source);
    return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
  }

  function expectThaiChoice(text: string, reversed: boolean) {
    const guarded = text.match(/(?:^|[.;]\s*)ถ้าเวียนศีรษะ\s*ให้\s*([^.;\n]+)/u)?.[1];
    const skip = expect.stringMatching(/^(?:skip this dose|(?:งด|ข้าม)(?:การให้)?ยา(?:มื้อ|ครั้ง)นี้)$/iu);
    const call = "โทรติดต่อคลินิก";
    expect(text).toContain("หรือ");
    expect(guarded?.trim().split(/\s*หรือ\s*/u)).toEqual(reversed ? [call, skip] : [skip, call]);
    expect(text.match(/เวียนศีรษะ/g)).toHaveLength(1);
    expect(text).not.toContain("เว้นแต่");
  }

  it("retains guarded withholding alternatives in either order without imposing a hold", () => {
    for (const reversed of [false, true]) for (const separator of [" or ", ", or ", " and "]) {
      const choice = separator !== " and ";
      const actions = ["skip this dose", "call the clinic"];
      if (reversed) actions.reverse();
      for (const input of orders("Take 1 tablet daily. If dizzy, " + actions.join(separator) + ".")) {
        const saved = JSON.stringify(input), course = importCanonicalCourse(input);
        expect(course.stages[0].administrations).toHaveLength(1);
        const dose = course.stages[0].administrations[0];
        expect(dose.amounts[0].quantity?.value).toBe(1);
        const graph = dose.syntax!.instructionGraph!;
        expect(graph.actions.map(action => action.sourceText)).toEqual(actions);
        if (choice) expect(dose.predicate).toBeUndefined();
        else expect(dose.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
        expect(graph.relations!.filter(edge => edge.kind === "if").map(edge => edge.toActionIndex)).toEqual([0, 1]);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        if (choice) {
          expect(en).toMatch(reversed ? /if dizzy, call the clinic or (?:skip|withhold) this dose/i
            : /if dizzy, (?:skip|withhold) this dose or call the clinic/i);
          expect(en.match(/dizz/gi)).toHaveLength(1);
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expectThaiChoice(th, reversed);
        } else expect(en).toMatch(/unless dizziness.*if dizzy, call the clinic/i);
        expect(JSON.stringify(input)).toBe(saved);
      }
    }
  });

  it("preserves the registered alternative connector and a preceding comma", () => {
    const original = getMedicationLexerLocalePack("en")!;
    registerMedicationLexerLocalePack({ ...original, apply(tokens, input) {
      return original.apply(tokens, input).map(token =>
        token.lower === "alternatively" ? { ...token, canonical: "or" } : token);
    } });
    try {
      for (const connector of [" alternatively ", ", alternatively "]) {
        for (const actions of [["skip this dose", "call the clinic"], ["call the clinic", "skip this dose"]]) {
          for (const input of orders("Take 1 tablet daily. If dizzy, " + actions.join(connector) + ".")) {
            const dose = importCanonicalCourse(input).stages[0].administrations[0];
            expect(dose.predicate).toBeUndefined();
            expect(dose.syntax!.instructionGraph!.actions.map(action => action.sourceText)).toEqual(actions);
            const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
            expectThaiChoice(text, actions[0] === "call the clinic");
            expect(text).not.toContain("alternatively");
          }
        }
      }
    } finally { registerMedicationLexerLocalePack(original); }
  });

  it("counts the surviving breakfast after an after-dinner dose increase", () => {
    const source = "Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the after-dinner dose to 2 tablets for 7 days";
    for (const input of orders(source)) {
      const saved = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const next = course.stages[1].administrations;
      expect(next.map(m => [m.schedule?.recurrence?.anchors, m.schedule?.recurrence?.frequency,
        m.amounts[0].quantity?.value])).toEqual([[["ACM", "ACV"], 2, 1], [["PCM"], 1, 1], [["PCV"], 1, 2]]);
      for (const branch of course.stages[0].administrations) {
        const choice = branch.choice!, after = branch.schedule?.recurrence?.anchors?.[0] === "PCM";
        const options = { ...query, eventClock: { CM: "08:00", CV: "18:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(input, { ...options, from: "2027-01-08T00:00:00Z" })
          .map(dose => [dose.time, dose.administration.amounts[0].quantity?.value])).toEqual([
          ["2027-01-08T" + (after ? "09:00" : "07:30") + ":00+00:00", 1],
          ["2027-01-08T" + (after ? "19:00" : "17:30") + ":00+00:00", after ? 2 : 1]
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: "d" }).totalUnits)
          .toBe(after ? 35 : 28);
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("separates a prospective course from the observation duration without inventing a scalar condition", () => {
    for (const suffix of [" for the next 2 days", ""]) {
      const source = "Give 5 mL every 6 hours if temperature is over 38 C for 24 hours" + suffix;
      for (const input of orders(source)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0], repeat = member.schedule?.recurrence;
        expect(member.amounts[0].quantity).toMatchObject({ value: 5 });
        expect(member.predicate).toMatchObject({ kind: "text", text: "temperature is over 38 C for 24 hours" });
        expect(repeat).toMatchObject({ period: 6, periodUnit: "h" });
        expect(repeat?.anchors).toBeUndefined();
        if (suffix) {
          const length = repeat?.courseLength;
          expect(length?.value).toBe(2);
          expect(length?.code ?? length?.unit).toBe("d");
          if (length?.unit) expect(["d", "days"]).toContain(length.unit);
        } else expect(repeat?.courseLength).toBeUndefined();
      }
    }
  });

  it("preserves the opposite relative clock limits of an elapsed rinse", () => {
    for (const link of [", or", " or", ", and"]) {
      const limits = "before 08:00" + link + " after 20:00";
      for (const input of orders("Rinse 10 mL for 30 seconds twice daily " + limits)) {
        const dose = importCanonicalCourse(input).stages[0].administrations[0];
        const args = dose.syntax!.instructionGraph!.actions[0].args;
        expect(args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity?.value).toBe(30);
        const times = args.filter(arg => arg.role === AdviceArgumentRole.Time);
        if (link === ", and") expect(times.map(arg => [arg.relation, arg.normalized]))
          .toEqual([["before", "08:00:00"], ["after", "20:00:00"]]);
        else {
          expect(times.map(arg => arg.text)).toEqual([limits]);
          expect(times[0].relation).toBeUndefined();
          expect(dose.schedule?.recurrence?.clocks?.length ?? 0).toBe(0);
          const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          expect(text).toContain(limits);
          expect(text).not.toContain("at " + limits);
        }
      }
    }
  });
});

describe("FULL6293349824 local occurrence and endpoint ownership", () => {
  it("keeps the delayed eye count and the selected NEXT breakfast option", () => {
    for (const count of [1, 3]) {
      const source = "Apply 1 drop right eye the next day 30 minutes before or 1 hour after breakfast, " +
        "wait 5 minutes, then apply 1 drop in the left eye" + (count === 3 ? " for 3 doses" : "");
      const parsed = parseSig(source);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
        fresh(parsed.fhirNext)]) {
        const before = structuredClone(input);
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(4);
        expect(new Set(members.map(m => m.choice?.groupId)).size).toBe(1);
        for (const [index, [right, left]] of [["07:30", "07:35"], ["09:00", "09:05"]].entries()) {
          const branch = members.filter(m => m.choice?.branchId === "branch-" + (index + 1));
          expect(branch.map(m => [m.target?.coding?.[0]?.code, m.schedule?.recurrence?.count]))
            .toEqual([["1290032005", 1], ["1290031003", count]]);
          const selected = branch[0].choice!;
          const options = { ...query, limit: 8, alternativeChoices: { [selected.groupId]: selected.branchId } };
          expect(nextDueDosesDetailed(input, options).map(dose => [
            dose.time, dose.administration.target?.coding?.[0]?.code, dose.administration.amounts?.[0].quantity?.value
          ])).toEqual([
            ["2027-01-02T" + right + ":00+00:00", "1290032005", 1],
            ...["02", "03", "04"].slice(0, count).map(day =>
              ["2027-01-" + day + "T" + left + ":00+00:00", "1290031003", 1])
          ]);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 5, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 1 + count, unit: "drop" });
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("ends the first phase without cutting off the continuing dose in the ADD phase", () => {
    const options = { instructionConceptMap: { "postoperative physiotherapy": {
      code: "postoperative-physiotherapy", role: AdviceArgumentRole.Activity as const, display: "postoperative physiotherapy",
      coding: { system: "urn:clinic:activity", code: "postoperative-physiotherapy" }
    } } };
    const saved = structuredClone(options);
    const event = "until postoperative physiotherapy", relative = "until the next morning";
    for (const [first, last] of [[event, ""], [relative, ""], [relative, event]]) {
      const source = "Take 1 tablet every 6 hours " + first + ", then add 1 tablet at bedtime" +
        (last ? " " + last : "");
      const parsed = parseSig(source, options);
      for (const key of ["shortText", "longText"] as const) {
        expect(parsed.items[0][key]).toContain(first);
        expect(parsed.items[1][key]).not.toContain(first);
      }
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
        fresh(parsed.fhirNext)]) {
        const before = structuredClone(input);
        const course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(2);
        expect(course.stages[0].administrations[0].phaseEnd).toMatchObject({
          anchor: first === event ? "coded-event" : "unresolved", description: first
        });
        const continued = course.stages[1].administrations;
        expect(continued.map(m => m.amounts[0].quantity?.value)).toEqual([1, 1]);
        expect(continued[0].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
        expect(continued[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
        for (const member of continued) {
          if (last) expect(member.phaseEnd).toMatchObject({
            anchor: "coded-event", description: event, contextCode: { text: "postoperative physiotherapy" }
          });
          else expect(member.phaseEnd).toBeUndefined();
        }
        expect(input).toStrictEqual(before);
      }
    }
    expect(options).toStrictEqual(saved);
  });
});

describe("FULL6294756902 ADD phase ownership", () => {
  it("I14 takes the continued onset from the new phase without changing its donor", () => {
    const activity = (code: string, display: string) => ({ code, display, role: AdviceArgumentRole.Activity as const,
      coding: { system: "urn:clinic:activity", code } });
    const first = "postoperative physiotherapy", second = "supervised exercise";
    const options = { instructionConceptMap: {
      [first]: activity("postoperative-physiotherapy", first), [second]: activity("supervised-exercise", second)
    } };
    const saved = structuredClone(options);
    for (const explicit of [true, false]) {
      const source = "Take 1 tablet every 6 hours starting at " + first + ", then add 1 tablet at bedtime" +
        (explicit ? " starting at " + second : "");
      const parsed = parseSig(source, options);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
        fresh(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(2);
        const initial = course.stages[0].administrations[0], continued = course.stages[1].administrations;
        // Compilation lifts an agreed onset to the stage; differing member boundaries stay local.
        expect(initial.phaseStart ?? course.stages[0].start).toMatchObject({ anchor: "coded-event", description: "starting at " + first,
          contextCode: { text: first, coding: [{ system: "urn:clinic:activity", code: "postoperative-physiotherapy" }] } });
        expect(initial.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
        expect(continued.map(m => m.amounts[0].quantity?.value)).toEqual([1, 1]);
        expect(continued[0].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
        expect(continued[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(preview.match(/\bbedtime\b/giu)).toHaveLength(1);
        expect(preview).not.toMatch(/\bbedtime starting\b/iu);
        if (explicit) expect(preview).toContain(second);
        for (const member of continued) {
          const onset = member.phaseStart ?? course.stages[1].start;
          if (explicit) expect(onset).toMatchObject({ anchor: "coded-event",
            description: "starting at " + second,
            contextCode: { text: second, coding: [{ system: "urn:clinic:activity", code: "supervised-exercise" }] } });
          else expect(onset).toBeUndefined();
        }
        expect(input).toStrictEqual(before);
      }
    }
    expect(options).toStrictEqual(saved);
  });
});
