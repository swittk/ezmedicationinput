import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  projectCanonicalCourse, toFhirR5Dosages } from "../src";
import type { CanonicalAdministration, CanonicalCourse, CanonicalRecurrence } from "../src";
import { AdviceArgumentRole as Role, AdviceForce, AdviceRelation as Rel, EventTiming as Event,
  FhirDayOfWeek as Day, FhirPeriodUnit as Period, type AdviceFrame, type MedicationCondition } from "../src/types";
import { realizeInstructionAction } from "../src/instruction-graph";

const start = "2027-01-04T00:00:00Z";
const week = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 7, durationUnit: Period.Day,
  limit: 16, eventClock: { MORN: "08:00", HS: "21:00", ACM: "07:30" } };
const pulse: MedicationCondition = { kind: "not", condition: { kind: "measurement", name: "pulse",
  registeredMeasurement: true, operation: "lt", value: 60, text: "pulse < 60" } };

function views(recurrence: CanonicalRecurrence, target?: CanonicalAdministration["conditionTarget"], coded = false) {
  const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
    kind: "administration", amounts: [{ quantity: { value: target?.dose?.value ?? 1, unit: "tab" } }],
    method: { text: "Take" }, schedule: { recurrence, code: coded ? { text: "QD", coding: [
      { system: "urn:ezmedicationinput:CodeSystem:timing-shorthand", code: "QD" }
    ] } : undefined }, ...(target && { conditionAllocationUnresolved: true,
      conditionTarget: { allocationUnresolved: true, dose: { value: 1, unit: "tab" }, ...target } })
  }] }] };
  const p = projectCanonicalCourse(course);
  return [course, ...[p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(wire => importCanonicalCourse(JSON.parse(JSON.stringify(wire))))];
}

describe("selecting an existing administration without splitting its dose", () => {
  it("keeps all seven bedtimes and evaluates only morning visits", () => {
    for (const dosage of views({ anchors: [Event["Before Sleep"]], clocks: ["08:00:00"] },
      { dose: { value: 3, unit: "tab" }, timeOfDay: ["08:00:00"], condition: pulse })) {
      expect(dosage.stages[0].administrations[0].conditionTarget?.condition).toEqual(pulse);
      for (const allowed of [true, false, undefined]) {
        const query = { ...week, evaluateCondition: (_: MedicationCondition, at: string) => {
          expect(at.slice(11, 16)).toBe("08:00");
          return allowed;
        } };
        const due = nextDueDoses(dosage, query).filter(t => t < "2027-01-11");
        expect(due.map(t => t.slice(11, 16))).toEqual(Array(7).fill(allowed ? ["08:00", "21:00"] : ["21:00"]).flat());
        const supply = () => calculateTotalUnits({ dosage, ...query });
        if (allowed === undefined) expect(supply).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
        else expect(supply().totalUnits).toBe(allowed ? 42 : 21);
      }
    }
  });

  it("selects Monday bedtime without affecting Monday morning or Thursday", () => {
    for (const dosage of views({ anchors: [Event.Morning, Event["Before Sleep"]], dayOfWeek: [Day.Monday, Day.Thursday] },
      { when: [Event["Before Sleep"]], excludedWeekdays: [Day.Monday], condition: pulse })) {
      const options = { ...week, evaluateCondition: () => false };
      expect(nextDueDoses(dosage, options).slice(0, 3).map(t => t.slice(8, 16))).toEqual(["04T08:00", "07T08:00", "07T21:00"]);
      expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(3);
      expect(calculateTotalUnits({ dosage, ...week, evaluateCondition: () => true }).totalUnits).toBe(4);
    }
  });

  it.each([
    { target: { when: [Event["Before Breakfast"]] }, time: "07:30:00" },
    { target: { when: [Event["Before Breakfast"]], offset: 15 }, time: "07:15:00" },
    { target: { clockLimit: { relation: Rel.Before, time: "20:00:00", quantity: { value: 30, unit: "min" } } }, time: "19:30:00" },
    { target: { clockLimit: { relation: Rel.After, time: "19:00:00", quantity: { value: 30, unit: "min" } } }, time: "19:30:00" },
    { target: { timeOfDay: ["08:00:00"] }, time: "08:00:00" },
  ] as { target: NonNullable<CanonicalAdministration["conditionTarget"]>; time: string }[])(
    "applies only the selected time $time and honors weekday restrictions", ({ target, time }) => {
      for (const day of [undefined, Day.Friday]) for (const dosage of views({ clocks: [time, "21:00:00"] },
        { ...target, excludedWeekdays: day ? [day] : undefined })) {
        const due = nextDueDoses(dosage, week).filter(t => t < "2027-01-11");
        expect(due.filter(t => t.includes("T21:00"))).toHaveLength(7);
        expect(due.filter(t => !t.includes("T21:00")).map(t => t.slice(8, 10)))
          .toEqual(day ? ["04", "05", "06", "07", "09", "10"] : []);
        expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(day ? 13 : 7);
      }
    });

  it("does not choose one of two morning doses or withhold an undivided partial amount", () => {
    for (const dosage of views({ clocks: ["08:00:00", "09:00:00"] }, { when: [Event.Morning] }))
      expect(() => nextDueDoses(dosage, week)).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    for (const dosage of views({ clocks: ["08:00:00", "21:00:00"] }, { timeOfDay: ["08:00:00"] })) {
      const dose = dosage.stages[0].administrations[0];
      const partial = { ...dose, amounts: [{ quantity: { value: 2, unit: "tab" } }] };
      expect(() => calculateTotalUnits({ ...week, dosage: { kind: "course", stages: [{ administrations: [partial] }] } }))
        .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });

  it("never guesses a missing event clock or drops an unrelated visit", () => {
    for (const dosage of views({ clocks: ["08:00:00", "21:00:00"] }, { when: [Event["Before Breakfast"]] })) {
      expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(14);
      for (const read of [() => nextDueDoses(dosage, { ...week, eventClock: {} }),
        () => calculateTotalUnits({ dosage, ...week, eventClock: {} })])
        expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });
});

describe("structured labels", () => {
  it.each([false, true])("keeps separate clinic defaults for calendar QD and numeric frequency (coded %s)", coded => {
    const query = { ...week, frequencyDefaults: { byCode: { QD: ["06:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
    for (const dosage of views({ frequency: 1, period: 1, periodUnit: Period.Day,
      dayOfWeek: [Day.Monday, Day.Thursday] }, undefined, coded)) for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      const times = nextDueDoses(parseSig(label, { locale }), query);
      expect(times.slice(0, 2).map(t => t.slice(8, 16))).toEqual(coded ? ["04T06:00", "07T06:00"] : ["04T08:00", "07T08:00"]);
    }
  });

  it.each([Rel.Before, Rel.After])("distinguishes %s dialysis from elapsed contact time", relation => {
    const quantity = { value: 30, unit: "min" };
    const activity = { role: Role.Activity, relation, conceptId: "dialysis-procedure", text: "dialysis",
      normalized: "dialysis", i18n: { en: "dialysis", th: "การฟอกไต" } };
    const render = (args: AdviceFrame["args"], locale = "en") => {
      const sourceText = "Soak gauze " + (args[0].relation === Rel.For ? "for " : "") + "30 minutes " + relation + " dialysis";
      return realizeInstructionAction({
        force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText,
        predicate: { lemma: "soak", semanticClass: "prepare", display: "Soak", i18n: { th: "แช่" } },
        args: [{ role: Role.Object, text: "gauze", conceptId: "gauze", i18n: { en: "gauze", th: "ผ้าก๊อซ" } }, ...args]
      }, locale, undefined, false);
    };
    for (const args of [[{ ...activity, quantity }], [{ role: Role.Duration, relation, text: "30 minutes", quantity }, activity]]) {
      expect(render(args)).toContain("30 minutes " + relation + " dialysis");
      expect(render(args, "th")).toContain("30 นาที" + (relation === Rel.Before ? "ก่อน" : "หลัง") + "การฟอกไต");
    }
    expect(render([{ role: Role.Duration, relation: Rel.For, text: "30 minutes", quantity }, activity]))
      .toContain("for 30 minutes " + relation + " dialysis");
  });
});
