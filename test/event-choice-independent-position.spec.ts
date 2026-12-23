import { describe, expect, it } from "vitest";
import { eventAlternativeScheduleProjections } from "../src/event-alternatives";
import type { CanonicalScheduleExpr } from "../src/types";
import {
  EventTiming, FhirPeriodUnit, parseSig, importCanonicalCourse, nextDueDosesDetailed, calculateTotalUnits,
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
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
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
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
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
      // The selected graph owns this complete action in 0.3.3; requiring a
      // duplicate legacy prose row would restore a removed interpretation owner.
      const swallowing = member.syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "swallow");
      expect(swallowing).toHaveLength(1);
      expect(swallowing![0]).toMatchObject({
        predicate: { semanticClass: "ingest", codings: expect.arrayContaining([
          expect.objectContaining({ system: "http://snomed.info/sct", code: "738995006" })
        ]) },
        args: expect.arrayContaining([expect.objectContaining({
          role: "manner", conceptId: "whole", codings: expect.arrayContaining([
            expect.objectContaining({ system: "http://snomed.info/sct", code: "255503000" })
          ])
        })]),
        span: { start: 118, end: 131 }, sourceText: "Swallow whole"
      });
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
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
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
      expect(second.every(member => member.amounts?.[0].quantity?.value === 2)).toBe(true);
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
        expect(due.map(dose => ({ time: dose.time, quantity: dose.administration.amounts?.[0].quantity?.value })))
          .toEqual(Array.from({ length: 10 }, (_, day) => ({
            time: "2027-01-" + String(day + 1).padStart(2, "0") + "T" + clock + ":00+00:00",
            quantity: day < 7 ? 1 : 2
          })));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 10, durationUnit: FhirPeriodUnit.Day }))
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
      expect(second.every(member => member.amounts?.[0].quantity?.value === 2)).toBe(true);
      for (const [index, member] of first.entries()) {
        const choice = member.choice!, clock = index ? "09:00" : "07:30";
        if (frequency === 1) expect(second[index].choice).toEqual(choice);
        else {
          expect(second[0].choice).toBeUndefined();
          expect(second[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        }
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00" }, limit: frequency,
          alternativeChoices: { [choice.groupId]: choice.branchId },
          config: { frequencyDefaults: { byCode: { BID: ["09:00", "17:00"] } } }
        };
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time))
          .toEqual((frequency === 1 ? [clock] : ["09:00", "17:00"])
            .map(value => "2027-01-08T" + value + ":00+00:00"));
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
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
      expect(second.every(member => member.amounts?.[0].quantity?.value === 2 && member.amounts?.[0].quantity?.unit === "tab")).toBe(true);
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
        expect(due.every(dose => dose.administration.amounts?.[0].quantity?.value === 2)).toBe(true);
        expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-01T00:00:00Z", durationValue: 10, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: supply, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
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
    expect([...first, ...next].every(member => member.amounts?.[0].quantity?.value === 1 &&
      member.amounts?.[0].quantity?.unit === "tab")).toBe(true);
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
        durationValue: 14, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 21, unit: "tab" });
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
        // The selected 033 action graph carries this instruction without a
        // duplicate free-text additionalInstruction row.
        const graph = member.syntax?.instructionGraph;
        expect(graph?.actions).toContainEqual(expect.objectContaining({
          predicate: expect.objectContaining({ lemma: "swallow" }),
          args: expect.arrayContaining([expect.objectContaining({ role: "manner", text: "whole" })])
        }));
        const holds = graph?.actions.filter(action => action.predicate.semanticClass === "withhold-administration") ?? [];
        expect(holds).toHaveLength(selected ? 1 : 0);
        if (selected) {
          const expected = anchors.includes(EventTiming["Before Breakfast"]) ? "before-breakfast"
            : anchors.includes(EventTiming["Before Dinner"]) ? "before-dinner" : "after-dinner";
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
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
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
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/for 2 days/);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/2\s*วัน/);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ยานี้");
      expect(member.conditionTarget).toMatchObject({ durationBounded: true,
        condition: { kind: "not", condition: { kind: "state", name: "dizzy" } }
      });
      // Ordering the drug on Jan 1 does not date the onset of dizziness.
      // No standing exclusion applies, but an active hold still needs review.
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
        eventClock: { EVE: "18:00" }, limit: 2
      };
      expect(() => nextDueDosesDetailed(input, options)).toThrow(/hold interval/);
      expect(() => nextDueDosesDetailed(input, {
        ...options, evaluateCondition: condition => evaluateMedicationCondition(condition, { dizzy: true })
      })).toThrow(/hold interval/);
      const due = nextDueDosesDetailed(input, {
        ...options, evaluateCondition: condition => evaluateMedicationCondition(condition, { dizzy: false })
      });
      expect(due.map(dose => dose.time)).toEqual(["2027-01-04T18:00:00+00:00", "2027-01-05T18:00:00+00:00"]);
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
      const before = members.find(member => member.schedule?.recurrence?.anchors?.includes(EventTiming["Before Breakfast"]))!;
      const after = members.find(member => member.schedule?.recurrence?.anchors?.includes(EventTiming["After Breakfast"]))!;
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

describe("next-day selected event option counts", () => {
  it.each([
    { name: "three configured meals", eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" },
      branches: [["07:30", "11:30", "17:30"], ["07:00", "11:00", "17:00"]], total: 3 },
    { name: "two configured meals", eventClock: { CM: "08:00", CV: "18:00" } as Record<string, string>,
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
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/Choose one branch/);
      for (const [index, member] of members.entries()) {
        const choice = member.choice!;
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(input, selected).map(dose => dose.time)).toEqual(
          fixture.branches[index].map(clock => "2027-01-02T" + clock + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: fixture.total, unit: "tab" });
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      }
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en" ? /Choose one:/ : /เลือกอย่างใดอย่างหนึ่ง:/);
        expect(text).toMatch(locale === "en" ? /30 minutes before meals.*1 hour before meals/ : /ก่อนอาหาร 30 นาที.*ก่อนอาหาร 1 ชั่วโมง/);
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
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: fixture.total, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source);
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).not.toBe("");
      if (fixture === fixtures[0]) for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        // The existing course-window owner can express the next day as day 2.
        // Both selected branches must still be finite, rather than daily.
        expect(text).toMatch(locale === "en"
          ? /(?:the next day|From day 2 onward:)/iu
          : /(?:วัน(?:ถัดไป|รุ่งขึ้น)|ตั้งแต่วันที่ 2 เป็นต้นไป:)/u);
        expect(text.match(locale === "en" ? /\bfor 2 doses\b/giu : /จำนวน 2 ครั้ง/gu)?.length)
          .toBeGreaterThanOrEqual(2);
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
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual([
          "2027-01-01T06:00:00+00:00",
          ...["2027-01-01", "2027-01-02", "2027-01-03"].map(day => day + "T" + clock + ":00+00:00")
        ]);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time,
          quantity: dose.administration.amounts?.[0].quantity?.value,
          unit: dose.administration.amounts?.[0].quantity?.unit
        }))).toEqual([
          { time: "2027-01-01T06:00:00+00:00", quantity: 1, unit: "tab" },
          ...["2027-01-01", "2027-01-02", "2027-01-03"].map(day => ({
            time: day + "T" + clock + ":00+00:00", quantity: 2, unit: "tab"
          }))
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 7, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL6207856110 suffix clock coordination", () => {
  it.each([{ connector: "หรือ", alternative: true }, { connector: "และ", alternative: false }])(
    "retains the selected $connector relation between complete Thai whole-hour clocks", ({ connector, alternative }) => {
      const source = "รับประทาน 1 เม็ด เวลา 8 นาฬิกา " + connector + " 20 นาฬิกา";
      const parsed = parseSig(source), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const saved = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(alternative ? 2 : 1);
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
        if (alternative) {
          expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
          expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
          expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
          expect(() => nextDueDosesDetailed(input, query)).toThrow(/Choose one branch/);
          for (const [index, member] of members.entries()) {
            const choice = member.choice!;
            const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
            expect(nextDueDosesDetailed(input, selected).map(dose => dose.time)).toEqual(
              ["01", "02"].map(day => "2027-01-" + day + "T" + (index ? "20" : "08") + ":00:00+00:00"));
            expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
              .toMatchObject({ totalUnits: 4, unit: "tab" });
          }
        } else {
          expect(members[0].choice).toBeUndefined();
          expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
          expect(nextDueDosesDetailed(input, query).map(dose => dose.time))
            .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: 8, unit: "tab" });
        }
        for (const member of members) expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        for (const locale of ["en", "th"]) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toMatch(locale === "en" ? /8:00 am.*8:00 pm/ : /08:00.*20:00/);
          if (alternative) expect(text).toMatch(locale === "en" ? /Choose one:/ : /เลือกอย่างใดอย่างหนึ่ง:/);
        }
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(saved);
      }
      expect(JSON.stringify(parsed)).toBe(original);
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
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 5, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 7, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([false, true])("keeps a counted option's allowance independent of its order: %s", countedFirst => {
    const counted: NonNullable<CanonicalScheduleExpr["eventAlternatives"]>[number] = { when: [EventTiming["After Breakfast"]], offset: 60, count: 1 };
    const uncounted: NonNullable<CanonicalScheduleExpr["eventAlternatives"]>[number] = { when: [EventTiming["Before Breakfast"]], offset: 30 };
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
    expect(shared.sharedCount).toEqual(projections[0].schedule.sharedCount);
    expect(JSON.stringify(schedule)).toBe(before);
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
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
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
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: total, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
      expect(JSON.stringify(parsed)).toBe(original);
    });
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
      const guard = "(?:if|when)[^.;]*(?:systolic\\s+(?:BP|blood pressure)|SBP)[^.;]*(?:over|above|>)[^.;]*100";
      expect(en).toMatch(new RegExp("(?:" + guard + "[^.;]*call the clinic|call the clinic[^.;]*" + guard + ")", "iu"));
      expect(en.toLowerCase()).toContain("swallow whole");
    }
    expect(JSON.stringify(input)).toBe(saved);
  });

it.each([
  ["Instill 1 drop in the right eye and 2 drops in the left eye", "at 22:00", 2],
  ["Instill 1 drop in the right eye in the morning and 2 drops in the left eye", "at bedtime", 1],
  ["Instill 1 drop in the right eye 30 minutes before or 60 minutes after breakfast and 2 drops in the left eye", "at bedtime", 1]
] as const)("binds an independent position to its own Event domain: %s", (heads, time, expected) => {
  const parsed = parseSig(heads + " 30 minutes before or 60 minutes after breakfast " + time + " for 3 doses");
  for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
    const positions = importCanonicalCourse(input).stages.flatMap(s => s.administrations).filter(member => {
      const rec = member.schedule?.recurrence;
      return rec?.anchors?.[0] === "HS" || rec?.clocks?.[0] === "22:00:00";
    });
    expect(positions).toHaveLength(expected);
    expect(positions.map(p => p.amounts?.[0].quantity?.value)).toEqual(expected === 2 ? [1, 2] : [2]);
  }
});

it.each([false, true])("keeps the independent bedtime and the projected dose pair on cold bilingual calendar labels (prior targeted restriction: %s)", targeted => {
  const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime. " +
    (targeted ? "Skip the after-breakfast dose on Mondays. " : "") + "Hold both doses on Fridays.";
  const carriers = (text: string) => {
    const p = parseSig(text);
    return [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext),
      fresh(toFhirR5Dosages(fresh(p.fhirNext)))];
  };
  const labels = new Set<string>();
  for (const carrier of carriers(source)) for (const locale of ["en", "th"] as const)
    labels.add(formatSig(carrier, "long", { locale, realizationMode: "normalized" }));
  for (const text of [source, ...labels]) for (const view of carriers(text)) {
    const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    const bedtime = members.find(m => !m.choice && m.schedule?.recurrence?.anchors?.includes(EventTiming["Before Sleep"]));
    expect(bedtime?.amounts?.[0]?.quantity?.value).toBe(1);
    for (const [anchor, time, units] of [[EventTiming["Before Breakfast"], "07:30", 12], [EventTiming["After Breakfast"], "09:00", targeted ? 11 : 12]] as const) {
      const c = members.find(m => m.schedule?.recurrence?.anchors?.includes(anchor))?.choice;
      expect(c).toBeDefined();
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        eventClock: { CM: "08:00", HS: "22:00" }, alternativeChoices: { [c!.groupId]: c!.branchId }, limit: units };
      const expected = [2,3,4,5,6,7].flatMap(day => units === 11 && day === 4 ? [[day, "22:00"]]
        : [[day, time], [day, "22:00"]]);
      expect(nextDueDosesDetailed(view, query).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual(expected.map(([day, clock]) => ["2027-01-0" + day + "T" + clock + ":00+00:00", 1]));
      expect(calculateTotalUnits({ ...query, dosage: view, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: units, unit: "tab" });
    }
  }
});
