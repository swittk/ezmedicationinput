import { describe, expect, it } from "vitest";
import {
  parseSig, parseSigAsync, lintSig, importCanonicalCourse, projectCanonicalCourse, nextDueDosesDetailed,
  calculateTotalUnits, formatSig, toFhirR5Dosages, FhirPeriodUnit,
  AdviceArgumentRole, evaluateMedicationCondition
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
  });

  it("keeps the same shared source choice through async parsing and lint", async () => {
    const async = await parseSigAsync(source);
    const members = async.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
    const linted = lintSig(source);
    expect(linted.items).toHaveLength(4);
    expect(new Set(linted.items.map(row => row.result.meta.canonical.administration?.choice?.groupId)).size).toBe(1);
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
    for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text).toContain(locale === "en" ? "breakfast" : "อาหารเช้า");
      expect(text).toContain(locale === "en" ? "dinner" : "อาหารเย็น");
      expect(text).toContain("30");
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
      }
      expect(JSON.stringify(input)).toBe(saved);
    });
});
