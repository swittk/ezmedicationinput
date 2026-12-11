import { AdviceArgumentRole } from "../src";
import { describe, expect, it } from "vitest";
import {
  parseSig, parseSigAsync, lintSig, importCanonicalCourse, projectCanonicalCourse, nextDueDosesDetailed,
  calculateTotalUnits, formatSig, toFhirR5Dosages, FhirPeriodUnit, evaluateMedicationCondition
} from "../src";
import { setDosageAlternativeChoice } from "../src/dosage-course";
import type { FhirR6DosageInstruction } from "../src/types";

const source = "Instill 1 drop in the left eye and 2 drops in the right eye 30 minutes before or 60 minutes after breakfast";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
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
      expect(due.map(dose => dose.administration.amounts[0].quantity?.value).sort()).toEqual([1, 2]);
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
    expect(JSON.stringify(input)).toBe(savedInput);
    expect(JSON.stringify(parsed)).toBe(savedParsed);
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


function q622901Alternatives(text: string, locale: "en" | "th") {
  const prefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
  expect(text.split(prefix)).toHaveLength(2);
  return text.split(prefix)[1].split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
}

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
    }
    expect(JSON.stringify(input)).toBe(saved);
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
 
// Imported original 032 controls and their 2cfb6803 additive obligations.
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
});

describe("FULL6292439675 meal replacement and bounded observations", () => {
  function orders(source: string) {
    const parsed = parseSig(source);
    return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
  }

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
        if (suffix) expect(repeat?.courseLength).toMatchObject({ value: 2 });
        else expect(repeat?.courseLength).toBeUndefined();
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
        if (link === ", and") expect(times.map(arg => arg.relation)).toEqual(["before", "after"]);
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
