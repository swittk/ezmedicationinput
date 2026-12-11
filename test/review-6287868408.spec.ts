import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed } from "../src";
import type { CanonicalCourse } from "../src";
import * as Q901 from "../src/index";
import * as incremental628675 from "../src";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("PR16 6286757495 observation keys and accepted administration history", () => {
  const start = "2027-01-02T00:00:00Z";
  const utc = { from: start, orderedAt: start, timeZone: "UTC", limit: 8 };
  const day = FhirPeriodUnit.Day, hour = FhirPeriodUnit.Hour;
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const clip = (days: number) => ({ value: days, unit: "d", comparator: "~" as const });
  function views(course: CanonicalCourse) {
    const output = Q901.projectCanonicalCourse(course);
    return [course, fresh(output.fhir), fresh(output.fhirNext)];
  }

  it("O02 and O03 complete recorded infusions without turning an exhausted count into a timestamp", () => {
    for (const [days, countMax, next] of [
      [1, 1, "2027-01-03T09:00:00+00:00"],
      [2, 2, "2027-01-05T09:00:00+00:00"],
      [1, 2, "2027-01-04T09:00:00+00:00"]
    ] as const) {
      const stamps = days === 1 ? ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
        : ["2027-01-02T14:00:00Z", "2027-01-03T14:00:00Z"];
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ kind: "administration", sourceMember: 0,
          amounts: [{ quantity: { value: 250, unit: "mL" } }],
          schedule: { explicitEvents: stamps, recurrence: { courseLength: clip(days),
            occurrenceDuration: 12, occurrenceDurationUnit: hour, countMax } } }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{
          kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 500, unit: "mL" } }],
          schedule: { recurrence: { ...daily, clocks: ["09:00:00"], count: 1 } }
        }] }
      ] };
      const from = days === 1 ? "2027-01-02T21:00:00Z" : "2027-01-04T01:00:00Z";
      for (const input of views(course)) {
        const before = structuredClone(input);
        for (const priorCount of [undefined, countMax]) {
          const query = { ...utc, from, priorDoseTimes: stamps.slice(0, countMax).reverse(), priorCount };
          const saved = structuredClone(query);
          expect(nextDueDoses(input, query)).toStrictEqual([next]);
          expect(nextDueDosesDetailed(input, query).map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value]))
            .toStrictEqual([[next, 500]]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 48, durationUnit: hour }))
            .toMatchObject({ totalUnits: 500, unit: "mL" });
          expect(query).toStrictEqual(saved);
        }
        // I01. Both infusions were given, but only the first start was recorded.
        const undated = { ...utc, from, priorCount: countMax };
        const unknownEnd = [undated, ...(days === 1 && countMax === 2
          ? [{ ...undated, priorDoseTimes: [stamps[0]] }] : [])];
        for (const query of unknownEnd) {
          const saved = structuredClone(query);
          expect(nextDueDoses(input, query)).toStrictEqual([]);
          expect(nextDueDosesDetailed(input, query)).toStrictEqual([]);
          expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 48, durationUnit: hour }))
            .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
          expect(query).toStrictEqual(saved);
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("INC6291747763 I01 requires a final start for an uncounted infusion phase with partial history", () => {
    const morning = "2027-01-02T08:00:00Z", evening = "2027-01-02T20:00:00Z";
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{ kind: "administration", sourceMember: 0,
        amounts: [{ quantity: { value: 250, unit: "mL" } }],
        schedule: { explicitEvents: [morning, evening], recurrence: {
          courseLength: clip(1), occurrenceDuration: 12, occurrenceDurationUnit: hour } } }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 500, unit: "mL" } }],
        schedule: { recurrence: { ...daily, clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(course);
    for (const input of views(course)) {
      const before = structuredClone(input);
      const history = { ...utc, from: "2027-01-02T21:00:00Z", priorCount: 2 };
      const complete = { ...history, priorDoseTimes: [morning, evening] };
      const partial = { ...history, priorDoseTimes: [morning] };
      const saved = structuredClone([complete, partial]);
      // The evening infusion runs until 08:00 on January 3. The next day starts on January 4.
      const next = "2027-01-04T09:00:00+00:00";
      expect(nextDueDoses(input, complete)).toStrictEqual([next]);
      expect(nextDueDosesDetailed(input, complete).map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value]))
        .toStrictEqual([[next, 500]]);
      expect(calculateTotalUnits({ dosage: input, ...complete, durationValue: 48, durationUnit: hour }))
        .toMatchObject({ totalUnits: 500, unit: "mL" });
      expect(nextDueDoses(input, partial)).toStrictEqual([]);
      expect(nextDueDosesDetailed(input, partial)).toStrictEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...partial, durationValue: 48, durationUnit: hour }))
        .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect([complete, partial]).toStrictEqual(saved);
      expect(input).toStrictEqual(before);
    }
    expect(course).toStrictEqual(original);
  });
});

describe("PR16 6286757495 selected timing and amount roles", () => {
  const api = incremental628675;
  const A = api.AdviceArgumentRole, R = api.AdviceRelation;
  function checkRow(selected: string, check: (text: string) => void) {
    const sourceText = "Call the clinic if you feel dizzy";
    const graph: incremental628675.CanonicalInstructionGraph = {
      sourceText, sourceLocale: "en",
      actions: [{ force: api.AdviceForce.Instruction,
        predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทรติดต่อ" } },
        args: [{ role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
        span: { start: 0, end: 15 }, sourceText: "Call the clinic" }],
      relations: [{ kind: R.If, toActionIndex: 0, text: "if you feel dizzy",
        span: { start: 16, end: 33 }, condition: { role: A.Condition, text: "dizzy", normalized: "Dizziness",
          coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
          i18n: { en: "dizzy", th: "เวียนศีรษะ" }, span: { start: 28, end: 33 } },
        conditionTiming: { role: A.Time, text: "breakfast", normalized: "CM", relation: R.Before,
          i18n: { en: "breakfast", th: "อาหารเช้า" }, sourceId: "independent-time",
          sourceExtensions: [{ url: "urn:clinic:timing-owner", valueString: "retain" }] } }]
    };
    const row: incremental628675.FhirDosage = {
      method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: api.FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
      additionalInstruction: [{ id: "direct-warning", text: sourceText,
        _text: api.withPrimitiveTranslation({ id: "direct-warning-text" }, "en", selected) }],
      extension: [api.buildInstructionGraphExtension(graph)!]
    };
    const original = structuredClone(row);
    const native = api.importCanonicalCourse([row]);
    for (const input of [native, fresh([row]), fresh(api.projectCanonicalCourse(native).fhirNext)]) {
      const before = structuredClone(input);
      const member = api.importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(member.syntax?.instructionGraph?.relations).toMatchObject(graph.relations!);
      const text = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain(selected.replace(/\.$/u, ""));
      check(text);
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(original);
  }

  it("B04 retains a complete timed guard once after a translated action", () => {
    checkRow("Contact the clinic if you feel dizzy before breakfast.", text => {
      expect(text.match(/contact the clinic/giu)).toHaveLength(1);
      expect(text.match(/dizzy/giu)).toHaveLength(1);
      expect(text.match(/before breakfast/giu)).toHaveLength(1);
    });
  });

  it("B04 separates the action time from the independent dizziness time", () => {
    for (const verb of ["Call", "Contact"]) {
      checkRow(verb + " the clinic before breakfast if you feel dizzy.", text => {
        expect(text).toContain(verb + " the clinic before breakfast if you feel dizzy before breakfast");
        expect(text.match(/dizzy/giu)).toHaveLength(1);
      });
    }
  });

  it("B05 keeps the timed dizziness condition off a later sentence", () => {
    for (const last of ["if no one answers", "before breakfast"]) {
      checkRow("Contact the clinic if dizzy. Leave a message " + last + ".", text => {
        expect(text.toLowerCase()).toContain(last + " (if you feel dizzy before breakfast)");
        expect(text.match(/leave a message/giu)).toHaveLength(1);
        expect(text).not.toContain(last + " before breakfast");
      });
    }
  });

  it("B05 distinguishes a terminal guard from an already timed first sentence", () => {
    checkRow("Contact the clinic if dizzy.", text => {
      expect(text).toContain("Contact the clinic if dizzy before breakfast");
      expect(text.match(/dizzy/giu)).toHaveLength(1);
    });
    checkRow("Contact the clinic if dizzy before breakfast. Leave a message if no one answers.", text => {
      expect(text.match(/dizzy/giu)).toHaveLength(1);
      expect(text.match(/before breakfast/giu)).toHaveLength(1);
    });
  });

  it("B06 audits a companion-only qualification on the two-tablet ordered dose", () => {
    const loading = api.withPrimitiveTranslation(undefined, "en", "For the loading dose only");
    const thai = api.withPrimitiveTranslation(loading, "th", "ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น");
    for (const [_text, missing] of [
      [loading, true], [thai, false], [undefined, false],
      [api.withPrimitiveTranslation(undefined, "en", "Ordered"), false]
    ] as const) {
      const role = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type",
        code: "ordered", display: "Ordered" }], ...(_text ? { _text } : {}) };
      const wire: incremental628675.FhirR6DosageInstruction = { step: [{ component: [{
        doseAndRate: [{ type: role, doseQuantity: { value: 2, unit: "tab" } }]
      }] }] };
      const original = structuredClone(wire);
      for (const input of [fresh(wire), api.importCanonicalCourse(wire), fresh(api.toFhirR5Dosages(wire))]) {
        const before = structuredClone(input);
        const amount = api.importCanonicalCourse(input).stages[0].administrations[0].amounts[0];
        expect(amount.quantity).toMatchObject({ value: 2, unit: "tab" });
        expect(amount.role).toMatchObject(role);
        expect(api.hasUntranslatedText(input, "th")).toBe(missing);
        expect(api.hasUntranslatedText(input, "en")).toBe(false);
        expect(input).toStrictEqual(before);
      }
      expect(wire).toStrictEqual(original);
    }
  });

  describe("PR16 6287868408 guard scope and coded amount wording", () => {
    it("B01 keeps a conjunctive message deadline separate from the timed dizziness guard", () => {
      checkRow("Contact the clinic if you feel dizzy and leave a message before breakfast.", text => {
        expect(text.match(/contact the clinic/giu)).toHaveLength(1);
        expect(text.match(/leave a message before breakfast/giu)).toHaveLength(1);
        expect(text.match(/if you feel dizzy before breakfast/giu)).toHaveLength(1);
        expect(text.match(/before breakfast/giu)).toHaveLength(2);
      });
      checkRow("Contact the clinic if you feel dizzy before breakfast and leave a message.", text => {
        expect(text.match(/if you feel dizzy before breakfast/giu)).toHaveLength(1);
        expect(text.match(/dizzy/giu)).toHaveLength(1);
        expect(text.match(/before breakfast/giu)).toHaveLength(1);
        expect(text.match(/leave a message/giu)).toHaveLength(1);
      });
    });

    it("I02 audits the ordered Coding display qualification on the two-tablet loading dose", () => {
      const english = "Ordered for the loading dose only";
      const thai = "ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น";
      const loading = api.withPrimitiveTranslation(undefined, "en", english);
      const both = api.withPrimitiveTranslation(loading, "th", thai);
      const stock = api.withPrimitiveTranslation(undefined, "en", "Ordered");
      for (const display of [undefined, "Ordered"]) {
        for (const [_display, missing, qualified] of [
          [loading, true, true], [both, false, true], [stock, false, false], [undefined, false, false]
        ] as const) {
          const coding = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered",
            ...(display ? { display } : {}), ...(_display ? { _display } : {}) };
          const wire: incremental628675.FhirR6DosageInstruction = { step: [{ component: [{
            doseAndRate: [{ type: { coding: [coding] }, doseQuantity: { value: 2, unit: "tab" } }]
          }] }] };
          const original = structuredClone(wire);
          for (const input of [fresh(wire), api.importCanonicalCourse(wire), fresh(api.toFhirR5Dosages(wire))]) {
            const before = structuredClone(input);
            const amount = api.importCanonicalCourse(input).stages[0].administrations[0].amounts[0];
            expect(amount.quantity).toMatchObject({ value: 2, unit: "tab" });
            expect(amount.role?.coding).toEqual([coding]);
            if (qualified) {
              expect(api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(english);
              if (!missing)
                expect(api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
            }
            expect(api.hasUntranslatedText(input, "en")).toBe(false);
            expect(api.hasUntranslatedText(input, "th")).toBe(missing);
            expect(input).toStrictEqual(before);
          }
          expect(wire).toStrictEqual(original);
        }
      }
    });
  });
});
