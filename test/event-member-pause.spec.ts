import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  parseSig, projectCanonicalCourse, toFhirR5Dosages, type CanonicalCourse
} from "../src";

const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 6, durationUnit: FhirPeriodUnit.Day, durationValue: 14 };
const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
const prefix = "Take 1 tablet daily at 08:00 for 2 doses, then stop for 2 days, then take 2 tablets daily starting at ";
const visit = " and take 3 tablets on 10 January 2027 at 07:00";

it("retains both a finite pause and a dialysis opening when a sibling has its own appointment", () => {
  for (const event of ["dialysis", "the end of dialysis"]) for (const separate of [true, false]) {
    const p = parseSig(prefix + event + (separate ? visit : ""));
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [fresh(p.meta.canonical.course!), fresh(p.fhir), fresh(p.fhirNext)]) {
      const saved = structuredClone(input);
      const step = importCanonicalCourse(input).stages[1];
      const member = step.administrations[0];
      if (event === "dialysis") {
        expect(member.phaseStart).toMatchObject({ anchor: "coded-event",
          contextCode: { coding: [expect.objectContaining({ code: "108241001" })] } });
      } else {
        expect(member.phaseStart).toMatchObject({ anchor: "unresolved", description: "starting at the end of dialysis" });
      }
      if (separate) {
        expect(step.start).toBeUndefined();
        expect(member).toMatchObject({ onsetReference: "previous-phase-end", onsetDays: 2 });
        const other = step.administrations[1];
        expect(other.schedule?.explicitEvents).toEqual(["2027-01-10"]);
        expect(other.onsetReference).toBeUndefined();
        expect(other.onsetDays).toBeUndefined();
      } else {
        expect(step.start).toMatchObject({ anchor: "previous-phase-end", displacement: { value: 2, unit: "d" } });
        expect(member.onsetReference).toBeUndefined();
        expect(member.onsetDays).toBeUndefined();
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/2 days after the end of the previous phase.*dialysis.*2 tablets/i);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("2 วันหลังสิ้นสุดขั้นตอนก่อนหน้า");
      expect(th).toContain(event === "dialysis" ? "ฟอกไต" : "starting at the end of dialysis");
      for (const read of [
        () => nextDueDoses(input, options), () => nextDueDosesDetailed(input, options),
        () => calculateTotalUnits({ ...options, dosage: input })
      ]) expect(read).toThrow(/RelativeTime: requires a treatment-start offset/);
      expect(input).toStrictEqual(saved);
    }
  }
});

it("keeps an explicitly dated alternative distinct from the selected dialysis boundary", () => {
  const parsed = parseSig(prefix + "dialysis or take 3 tablets on 10 January 2027 at 07:00");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = fresh(parsed.fhirNext);
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
    fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
    const step = importCanonicalCourse(input).stages[1];
    const [local, separate] = step.administrations;
    expect(step.administrations).toHaveLength(2);
    expect(local.amounts?.[0].quantity?.value).toBe(2);
    expect(local.phaseStart).toMatchObject({ anchor: "coded-event", description: "starting at dialysis" });
    expect(local).toMatchObject({ onsetReference: "previous-phase-end", onsetDays: 2 });
    expect(separate.amounts?.[0].quantity?.value).toBe(3);
    expect(separate.schedule?.explicitEvents).toEqual(["2027-01-10"]);
    expect(separate.phaseStart).toBeUndefined();
    expect(separate.onsetDays).toBeUndefined();
    expect(() => nextDueDoses(input, options)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ ...options, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it("leaves a dated sibling independent when the unresolved member follows it", () => {
  const member = { kind: "administration" as const, amounts: [{ quantity: { value: 2, unit: "tab" } }],
    phaseStart: { anchor: "unresolved" as const, description: "starting at the end of dialysis" },
    onsetReference: "previous-phase-end" as const, onsetDays: 2 };
  const course: CanonicalCourse = { kind: "course", stages: [
    { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }] }] },
    { administrations: [
      { kind: "administration", amounts: [{ quantity: { value: 3, unit: "tab" } }],
        schedule: { explicitEvents: ["2027-01-10"] } }, member
    ] }
  ] };
  const saved = structuredClone(course);
  const wire = projectCanonicalCourse(course);
  for (const input of [fresh(wire.fhir), fresh(wire.fhirNext)]) {
    const [first, second] = importCanonicalCourse(input).stages[1].administrations;
    expect(first.onsetDays).toBeUndefined();
    expect(first.schedule?.explicitEvents).toEqual(["2027-01-10"]);
    expect(second).toMatchObject({ phaseStart: member.phaseStart, onsetReference: "previous-phase-end", onsetDays: 2 });
  }
  expect(course).toStrictEqual(saved);
});
