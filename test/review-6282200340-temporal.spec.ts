import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirDayOfWeek, FhirPeriodUnit,
  buildInstructionGraphExtension, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse, toDosageDetails, toFhirR5Dosages,
  type CanonicalCourse, type CanonicalInstructionGraph, type FhirDosage
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  fresh(parsed.meta.canonical.course!),
  fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
  fresh(parsed.fhirNext)
];
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};
import * as q628220 from "../src/index";
import { cycleDayConstraintExtension as q628220Cycle } from "../src/fhir";
describe("FULL6282200340 selected clinical wording and eligible phase coverage", () => {
  type Wire = q628220.FhirR6DosageInstruction;
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { locale: "th", realizationMode: "normalized" } as const;
  const styles = ["long", "short"] as const;
  const translation = (lang: string, text: string) => ({
    extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: lang }, { url: "content", valueString: text }
    ] }]
  });
  const tablet = () => ({
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
  });
  const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
  const conditioned = (text: string, value: number | boolean): Wire => fresh({ step: [{ component: [{
    ...tablet(),
    condition: [{ text: "Check both findings", extension: [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
      extension: [{ url: "predicate", extension: [
        { url: "kind", valueCode: "all" },
        { url: "conditions", extension: [
          ...typeof value === "boolean" ? [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: "knee swelling" },
            { url: "expected", valueBoolean: value }
          ] : [
            { url: "kind", valueCode: "measurement" }, { url: "name", valueString: "SBP" },
            { url: "operation", valueCode: "lt" }, { url: "value", valueDecimal: value },
            { url: "unit", valueString: "mmHg" }
          ],
          { url: "text", valueString: text }
        ] },
        { url: "conditions", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
          { url: "text", valueString: "dizziness" }, { url: "expected", valueBoolean: true }
        ] }
      ] }]
    }] }]
  }] }] });

  it("I01 compares independent state text when exact policy sees no separate wording", () => {
    for (const [side, other] of [["left", "right"], ["right", "left"]]) {
      const text = side + " knee swelling";
      const a = conditioned(text, true), b = conditioned(other + " knee swelling", true);
      const before = structuredClone([a, b, exact]);
      expect(importCanonicalCourse(a).stages[0].administrations[0].predicate).toMatchObject({
        kind: "all", conditions: [{ kind: "state", name: "knee swelling", expected: true, text },
          { kind: "state", name: "dizziness", expected: true }]
      });
      expect(q628220.compareDosages(a, b, exact).status).toBe("different");
      expect(q628220.areDosagesEquivalent(a, b, exact)).toBe(false);
      expect(q628220.compareDosages(a, conditioned(text, false), exact).status).toBe("different");
      expect(q628220.compareDosages(a, fresh(a), exact).status).toBe("equivalent");
      expect([a, b, exact]).toStrictEqual(before);
    }
  });

  it("I02 leaves unmatched posture indeterminate under Clinical without hiding cutoff differences", () => {
    for (const [first, second] of [["standing", "seated"], ["seated", "standing"]]) {
      const a = conditioned("SBP < 90 mmHg while " + first, 90);
      const b = conditioned("SBP < 90 mmHg while " + second, 90);
      const before = structuredClone([a, b]);
      expect(q628220.compareDosages(a, b).status).toBe("indeterminate");
      expect(q628220.areDosagesEquivalent(a, b)).toBe(false);
      expect(q628220.compareDosages(a, b, exact).status).toBe("different");
      expect(q628220.compareDosages(a, fresh(a)).status).toBe("equivalent");
      expect(q628220.compareDosages(a, conditioned("SBP < 85 mmHg while " + second, 85)).status)
        .toBe("different");
      expect([a, b]).toStrictEqual(before);
    }
  });

  it("I03 presents the selected second-session description and the relative reference point separately", () => {
    const complete = "Two hours after the second dialysis session.";
    const end = { contextReference: { reference: "Appointment/dialysis", display: "Dialysis session" },
      offsetDuration: { value: 2, unit: "h", code: "h", system: "http://unitsofmeasure.org" } };
    for (const include of [true, false]) {
      const wire: Wire = fresh({ step: [{ component: [tablet()],
        end: include ? { ...end, _text: translation("en", complete) } : end }] });
      const native = importCanonicalCourse(wire);
      expect(native.stages[0].end).toMatchObject({ anchor: "resource-reference", displacement: { value: 2, unit: "h" } });
      for (const input of [wire, native]) {
        const saved = structuredClone(input);
        for (const style of styles) {
          const text = formatSig(input, style, en);
          expect(text).toContain("Timing requires review");
          expect(text.split(complete)).toHaveLength(include ? 2 : 1);
          expect(text.split("2 hours after Dialysis session")).toHaveLength(2);
          expect(text).not.toContain("after Two hours after");
        }
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("I04 compares selected component and header directions even with identical base wording", () => {
    const base = "Apply a thin layer", header = "Apply a light coating", site = "Apply on the left cheek";
    for (const selected of [site, header]) {
      const component = { text: base, _text: translation("en", selected),
        timing: { repeat: { timeOfDay: ["08:00:00"] } } };
      const wire: Wire = fresh({ renderedInstruction: base, _renderedInstruction: translation("en", header),
        step: [{ component: [component] }] });
      const saved = structuredClone(wire);
      for (const style of styles) {
        const text = formatSig(wire, style, en);
        expect(text.split(header)).toHaveLength(2);
        expect(text.split(site)).toHaveLength(selected === site ? 2 : 1);
        expect(text).toContain(style === "short" ? "08:00" : "8:00 am");
        const alone: Wire = fresh({ step: [{ component: [component] }] });
        expect(formatSig(alone, style, en)).toContain(selected);
      }
      expect(wire).toStrictEqual(saved);
    }
  });

  it("I08 keeps the bleeding restriction beside typed menstrual days and audits the same qualifier", () => {
    const stock = "On days 2–4 of the menstrual cycle";
    for (const restricted of [true, false]) {
      const sourceText = stock + (restricted ? ", only while bleeding." : ".");
      const marker = q628220Cycle({ days: [2, 3, 4],
        cycleConcept: { system: "https://www.nlm.nih.gov/mesh", code: "D008597" },
        reason: "missing-or-unresolved-cycle-anchor", sourceText });
      const row: FhirDosage = fresh({ ...tablet(), modifierExtension: [marker] });
      const wire: Wire = fresh({ step: [{ component: [{ ...tablet(), modifierExtension: [marker] }] }] });
      for (const input of [row, wire, importCanonicalCourse(row), importCanonicalCourse(wire)]) {
        const saved = structuredClone(input);
        expect(importCanonicalCourse(input).stages[0].administrations[0].cycleDays)
          .toMatchObject({ days: [2, 3, 4], sourceText });
        const english = formatSig(input, "long", en), thai = formatSig(input, "long", th);
        expect(english).toContain("On days 2-4 of the menstrual cycle");
        expect(thai).toContain("วันที่ 2-4 ของรอบเดือน");
        for (const text of [english, thai])
          expect(text.split("only while bleeding")).toHaveLength(restricted ? 2 : 1);
        if (!restricted) {
          expect(english.match(/menstrual cycle/giu)).toHaveLength(1);
          expect(thai).not.toContain("menstrual cycle");
        }
        expect(q628220.hasUntranslatedText(input, "th")).toBe(restricted);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("B04 recognizes the whole registered boundary display without hiding added wording", () => {
    const display = "Onset of menstrual cycle (qualifier value)";
    for (const extra of ["", " after clinic confirmation"]) {
      const contextCode = { text: display + extra,
        coding: [{ system: "http://snomed.info/sct", code: "769564007", display }] };
      const wire: Wire = fresh({ step: [{ end: { contextCode }, component: [tablet()] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const saved = structuredClone(input);
        expect(formatSig(input, "long", th)).toContain(extra ? display + extra : "วันแรกที่ประจำเดือนมา");
        expect(q628220.hasUntranslatedText(input, "th")).toBe(Boolean(extra));
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("B07 uses only eligible nested branches when inheriting a known predecessor end", () => {
    const member = (plan: string, phase: string, dose: number) => ({
      kind: "administration" as const, amounts: [{ quantity: { value: dose, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["08:00:00"] } },
      choice: { groupId: "plan", branchId: plan, nested: { groupId: "phase", branchId: phase } }
    });
    for (const canSkip of [false, true]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { start: { anchor: "treatment-day-start", displacement: { value: 0, unit: "d" } },
          end: { anchor: "treatment-day-start", displacement: { value: 2, unit: "d" } },
          administrations: [member("A", "early", 1), member("B", "late", 2)] },
        { administrations: [member("A", "early", 3), member("B", "late", 4),
          ...(canSkip ? [member("A", "late", 5)] : [])] }
      ] };
      const saved = structuredClone(course);
      for (const style of styles) {
        const text = formatSig(course, style, en);
        expect(text).toContain(canSkip ? "After the previous phase" : "From day 3 onward");
        expect(text).not.toContain(canSkip ? "From day 3 onward" : "After the previous phase");
      }
      expect(course).toStrictEqual(saved);
    }
  });

  it("B08 audits a companion-only rate unit without manufacturing a numeric rate", () => {
    const label = "มิลลิลิตรต่อชั่วโมง";
    for (const supplied of [true, false]) {
      const rateQuantity = { _unit: supplied ? translation("th", label) : { id: "metadata-only" } };
      const wire: Wire = fresh({ step: [{ component: [{ timing: tablet().timing,
        doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" }, rateQuantity }] }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const saved = structuredClone(input);
        const amount = importCanonicalCourse(input).stages[0].administrations[0].amounts![0];
        expect(amount.quantity).toMatchObject({ value: 500, unit: "mL" });
        expect(amount.rate?.value).toBeUndefined();
        if (supplied) expect(formatSig(input, "long", th)).toContain(label);
        expect(q628220.hasUntranslatedText(input, "en")).toBe(supplied);
        expect(q628220.hasUntranslatedText(input, "th")).toBe(false);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("B09 audits route directions supplied only through a primitive translation", () => {
    const label = "รับประทานโดยใช้กระบอกป้อนยา";
    for (const supplied of [true, false]) {
      const route = supplied ? { _text: translation("th", label) }
        : { coding: [{ system: "http://snomed.info/sct", code: "26643006" }] };
      const wire: Wire = fresh({ step: [{ component: [{ ...tablet(), route }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const saved = structuredClone(input);
        if (supplied) expect(formatSig(input, "long", th)).toContain(label);
        expect(q628220.hasUntranslatedText(input, "en")).toBe(supplied);
        expect(q628220.hasUntranslatedText(input, "th")).toBe(false);
        expect(input).toStrictEqual(saved);
      }
    }
  });
});
