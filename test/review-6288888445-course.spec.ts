import { describe, expect, it } from "vitest";

import { FhirPeriodUnit, nextDueDoses, calculateTotalUnits } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

import * as Q901 from "../src/index";

import type { CanonicalCourse } from "../src/index";

import { nextDueDosesDetailed } from "../src";

describe("FULL6282200340 complete transition and cadence ownership", () => {
  const day = FhirPeriodUnit.Day, hour = FhirPeriodUnit.Hour;
  const daily = () => ({ frequency: 1, period: 1, periodUnit: day });
  const start = "2027-01-02T00:00:00Z";
  const utc = { orderedAt: start, from: start, timeZone: "UTC", limit: 8 };
  const clip = (value = 1) => ({ value, unit: "d", comparator: "~" as const });
  const first = "2027-01-02T08:00:00+00:00", appointment = "2027-01-04T09:00:00+00:00";
  const views = (course: CanonicalCourse) => {
    const output = Q901.projectCanonicalCourse(course);
    return [course, fresh(output.fhir), fresh(output.fhirNext)];
  };
  const due = (input: ReturnType<typeof views>[number], options: typeof utc & {
    priorDoseTimes?: string[]; priorCount?: number
  }, points: [string, number][], unit: string) => {
    const saved = structuredClone(options);
    expect(nextDueDoses(input, options)).toStrictEqual(points.map(([time]) => time));
    expect(nextDueDosesDetailed(input, options).map(item => [
      item.time, item.administration.amounts?.[0].quantity?.value, item.administration.amounts?.[0].quantity?.unit
    ])).toStrictEqual(points.map(([time, value]) => [time, value, unit]));
    expect(options).toStrictEqual(saved);
  };

  it.each(["dated", "parallel", "weekly"] as const)(
    "FULL6288888445 keeps the %s transition unresolved past a clipped induction", kind => {
      const induction = { ...daily(), clocks: ["08:00:00"], courseLength: clip() };
      const course: CanonicalCourse = { kind: "course",
        ...(kind === "weekly" ? { cycleCount: 2, cycleInterval: { value: 7, unit: "d" } } : {}),
        stages: [
          { administrations: [{
            kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: { recurrence: { ...induction, sharedCount: { groupId: "induction", count: 2 } } }
          }, ...(kind === "parallel" ? [{
            kind: "administration" as const, amounts: [{ quantity: { value: 3, unit: "tab" } }],
            schedule: { recurrence: { ...induction, clocks: ["14:00:00"] } }
          }] : [])] },
          { start: { anchor: "previous-phase-next-day" }, administrations: [{
            kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
            schedule: kind === "dated" ? { explicitEvents: ["2027-01-04T09:00:00Z"] }
              : { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
          }] }
        ] };
      const original = structuredClone(course);
      for (const input of views(course)) {
        const saved = structuredClone(input);
        const supply = (from: string, durationValue: number) => calculateTotalUnits({
          dosage: input, ...utc, from, durationValue, durationUnit: hour
        });
        const points: [string, number][] = [[first, 1]];
        if (kind === "parallel") points.push(["2027-01-02T14:00:00+00:00", 3]);
        if (kind === "weekly") points.push(["2027-01-09T08:00:00+00:00", 1]);
        due(input, utc, points, "tab");
        expect(supply("2027-01-02T16:00:00Z", 8).totalUnits).toBe(0);
        const from = kind === "dated" ? "2027-01-04T00:00:00Z" : "2027-01-03T00:00:00Z";
        expect(() => supply(from, 24)).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
        const known = supply(start, 72);
        expect(known).toMatchObject({ totalUnits: kind === "parallel" ? 4 : 1, unit: "tab" });
        expect(known.explanation).toContain("Later stages were not counted");
        if (kind === "weekly") {
          // Opening the second cycle does not settle the first cycle's missing transition.
          const both = supply(start, 8 * 24);
          expect(both.totalUnits).toBe(2);
          expect(both.explanation).toContain("Later stages were not counted");
          expect(() => supply("2027-01-10T00:00:00Z", 24))
            .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
        }
        expect(input).toStrictEqual(saved);
      }
      if (kind === "dated") {
        const independent: CanonicalCourse = { ...course, stages: [course.stages[0],
          { administrations: course.stages[1].administrations }] };
        for (const input of views(independent)) {
          due(input, utc, [[first, 1], [appointment, 2]], "tab");
          expect(calculateTotalUnits({ dosage: input, ...utc, from: "2027-01-04T00:00:00Z",
            durationValue: 24, durationUnit: hour })).toMatchObject({ totalUnits: 2, unit: "tab" });
        }
      }
      expect(course).toStrictEqual(original);
    });
});

import * as Q628888 from "../src";

import { setDosageAlternativeChoice as q628888Choice } from "../src/dosage-course";

describe("FULL6288888445 course directions and branch scope", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const en = { locale: "en-GB", realizationMode: "normalized" } as const;
  const translation = (text: string) => Q628888.withPrimitiveTranslation(undefined, "en-GB", text);
  const tablet = (clock: string, once = false): Q628888.FhirDosage => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { ...(once ? { count: 1 } : {}), frequency: 1, period: 1, periodUnit: Q628888.FhirPeriodUnit.Day,
      timeOfDay: [clock] } }
  });

  it("I01 retains the selected dialysis session beside the typed offset for definition and path anchors", () => {
    const sentence = "Two hours after the second dialysis session.";
    for (const [key, id, anchor] of [
      ["contextDefinition", "urn:clinic:dialysis", "definition"],
      ["contextPath", "Procedure.occurrence", "path"]
    ] as const) for (const translated of [true, false]) {
      const end = { [key]: id, offsetDuration: { value: 2, system: "http://unitsofmeasure.org", code: "h" },
        ...(translated ? { _text: translation(sentence) } : {}) };
      const wire: Q628888.FhirR6DosageInstruction = fresh({ step: [{ end, component: [tablet("08:00:00")] }] });
      const native = Q628888.importCanonicalCourse(wire);
      expect(native.stages[0].end).toMatchObject({ anchor, [key]: id, displacement: { value: 2, code: "h" } });
      for (const input of [wire, native]) {
        const before = structuredClone(input);
        for (const style of ["short", "long"] as const) {
          const text = Q628888.formatSig(input, style, en);
          expect(text.split(sentence)).toHaveLength(translated ? 2 : 1);
          expect(text).toContain("2 hours after " + id);
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("I02 retains a plain application header beside a distinct selected component and covers equal wording once", () => {
    const header = "Apply a thin layer", site = "Apply on the left cheek";
    for (const selected of [site, header]) {
      const wire: Q628888.FhirR6DosageInstruction = fresh({ renderedInstruction: header,
        step: [{ component: [{ text: header, _text: translation(selected) }] }] });
      const before = structuredClone(wire), imported = Q628888.fromFhir(wire, en);
      const explicit = fresh(Q628888.toFhirR5Dosages(wire));
      const single = fresh([{ text: header, _text: translation(selected) }]);
      const lifted = Q628888.importCanonicalCourse(single);
      const converted = Q628888.projectCanonicalCourse(lifted);
      const saved = structuredClone([explicit, single, lifted, converted]);
      for (const style of ["short", "long"] as const) {
        for (const text of [Q628888.formatSig(wire, style, en),
          style === "long" ? imported.longText : imported.shortText]) {
          expect(text.split(header)).toHaveLength(2);
          expect(text.split(site)).toHaveLength(selected === site ? 2 : 1);
        }
        const paired = Q628888.formatSig(explicit, style, en);
        expect(paired.split(header)).toHaveLength(2);
        expect(paired.split(site)).toHaveLength(selected === site ? 2 : 1);
        for (const input of [single, lifted, fresh(converted.fhir), fresh(converted.fhirNext)])
          expect(Q628888.formatSig(input, style, en)).toBe(selected);
      }
      expect([explicit, single, lifted, converted]).toStrictEqual(saved);
      expect(wire).toStrictEqual(before);
    }
  });

  it("I03 qualifies each shared appointment option by its own phase choice without requiring it for standard doses", () => {
    function step(groupId: string, days: number, branchId: string, clock: string) {
      const standard = tablet("08:00:00", true), timed = tablet(clock, true);
      q628888Choice(standard, { groupId, branchId: "standard" });
      q628888Choice(timed, { groupId, branchId: "appointment", nested: { groupId: "slot", branchId } });
      return { start: { contextCode: { coding: [
        { system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }
      ] }, offsetDuration: { value: days, system: "http://unitsofmeasure.org", code: "d" } },
        component: [standard, timed] };
    }
    const source: Q628888.FhirR6DosageInstruction = { step: [
      step("first", 0, "early", "10:00:00"), step("second", 1, "late", "16:00:00")
    ] };
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 6 };
    for (const input of [Q628888.importCanonicalCourse(source), fresh(Q628888.toFhirR5Dosages(source)), fresh(source)]) {
      const before = structuredClone(input);
      for (const locale of ["en", "th"] as const) for (const style of ["short", "long"] as const) {
        const text = Q628888.formatSig(input, style, { ...en, locale });
        const prefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
        const conditional = locale === "en" ? " only if " : " เฉพาะเมื่อ ";
        const branches = (text.match(/\(\d+\) \(\d+\)/gu) ?? []).map(pair => pair.match(/\d+/gu)!);
        expect(branches).toHaveLength(2);
        expect(new Set([...branches[0], ...branches[1]]).size).toBe(4);
        const choices = branches.map(([parent, child]) => "(" + child + ")" + conditional + "(" + parent + ")");
        expect(text).toContain(prefix + choices.join(locale === "en" ? " or " : " หรือ ") + ".");
        expect(text.split(conditional)).toHaveLength(3);
      }
      for (const [slot, time] of [
        ["early", "2027-01-01T10:00:00+00:00"], ["late", "2027-01-02T16:00:00+00:00"]
      ]) {
        const alternativeChoices = { first: "appointment", second: "appointment", slot };
        expect(Q628888.nextDueDosesDetailed(input, { ...query, alternativeChoices }).map(dose => dose.time))
          .toEqual([time]);
        expect(Q628888.calculateTotalUnits({ dosage: input, ...query, alternativeChoices,
          durationValue: 2, durationUnit: Q628888.FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 1, unit: "tab" });
      }
      for (const [first, second, slot, hours] of [
        ["standard", "standard", undefined, ["08", "08"]],
        ["appointment", "standard", "early", ["10", "08"]],
        ["standard", "appointment", "late", ["08", "16"]]
      ] as const) {
        const alternativeChoices = { first, second, ...(slot ? { slot } : {}) };
        const due = Q628888.nextDueDosesDetailed(input, { ...query, alternativeChoices });
        expect(due.map(event => [event.time, event.administration.amounts?.[0].quantity?.value]))
          .toEqual(hours.map((hour, index) => ["2027-01-0" + (index + 1) + "T" + hour + ":00:00+00:00", 1]));
      }
      expect(input).toStrictEqual(before);
    }
  });
});
