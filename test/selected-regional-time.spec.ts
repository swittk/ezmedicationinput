import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, buildInstructionGraphExtension,
  formatSig, importCanonicalCourse, nextDueDoses, withPrimitiveTranslation as q627886Translation,
  type CanonicalInstructionGraph, type FhirDosage } from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

describe("FULL6278860982 selected clinical wording and provider boundaries", () => {
  const day = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const regional = (base: string, general: string, tag: string, specific?: string) => {
    const labels = q627886Translation(undefined, base, general);
    return specific ? q627886Translation(labels, tag, specific) : labels;
  };
  // A single authored dosage, expressed independently on each supported wire shape.
  const forms = (row: FhirDosage) => {
    const { site, ...fields } = row;
    const component = site ? { ...fields, site: { concept: site } } : fields;
    return [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [component] }] })];
  };
  const once = (text: string, phrase: string) =>
    expect(text.toLowerCase().split(phrase.toLowerCase())).toHaveLength(2);

  it("I07 retains the measured lead time once before the selected weekly clock", () => {
    for (const [label, phrase] of [
      ["08:00 every Monday", "15 minutes before 08:00 every Monday"],
      ["15 minutes before 08:00 every Monday", "15 minutes before 08:00 every Monday"],
      ["08:00 on Mondays", "15 minutes before 08:00 on Mondays"]
    ]) {
      const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "call", semanticClass: "counsel", display: "Call" },
        sourceText: "", span: { start: 0, end: 0 }, args: [
          { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic", i18n: { en: "the clinic" } },
          { role: AdviceArgumentRole.Time, text: label, normalized: "08:00", relation: AdviceRelation.Before,
            quantity: { value: 15, unit: "min" }, i18n: { en: label } }
        ]
      }] };
      const row = { extension: [buildInstructionGraphExtension(graph)!],
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: { ...day, timeOfDay: ["08:00:00"] } } };
      for (const input of forms(row)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        const action = member.syntax!.instructionGraph!.actions.find(item => item.predicate.lemma === "call")!;
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject({
          text: label, normalized: "08:00", relation: AdviceRelation.Before,
          quantity: { value: 15, unit: "min" }, i18n: { en: label }
        });
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        once(text, "call the clinic");
        once(text, phrase);
        once(text, "15 minutes");
        expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(input).toStrictEqual(before);
      }
    }
  });

  const activityForms = (base: string, general: string, tag: string, specific?: string) => forms({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { extension: [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
      extension: [
        { url: "relation", valueCode: "before" },
        { url: "activity", valueCodeableConcept: { text: "the procedure", _text: regional(base, general, tag, specific) } },
        { url: "offset", valueQuantity: { value: 30, unit: "minutes", system: "http://unitsofmeasure.org", code: "min" } }
      ]
    }] } }
  });

  it("B04 keeps the same regional procedure and lead time in both English styles", () => {
    for (const label of ["the second dialysis session", undefined]) {
      for (const input of activityForms("en", "the procedure", "en-GB", label)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.activityTiming).toMatchObject([{ relation: "before", offset: 30 }]);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, { locale: "en-GB", realizationMode: "normalized" });
          once(text, "30 minutes before " + (label ?? "the procedure"));
          if (label) expect(text).not.toContain("the procedure");
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("O01 keeps the requested Thai procedure wording and lead time without separate advice", () => {
    for (const label of ["การตรวจตาซ้าย", undefined]) {
      for (const input of activityForms("th", "การตรวจ", "th-TH", label)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.activityTiming).toMatchObject([{ relation: "before", offset: 30 }]);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, { locale: "th-TH", realizationMode: "normalized" });
          once(text, "ก่อน" + (label ?? "การตรวจ") + " 30 นาที");
          once(text, "การตรวจ");
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("FULL6280349120 I08 keeps the offset on a selected meal with a weekday qualifier", () => {
    for (const [label, phrase] of [
      ["breakfast every Monday", "15 minutes before breakfast every Monday"],
      ["15 minutes before breakfast every Monday", "15 minutes before breakfast every Monday"],
      ["breakfast on Mondays", "15 minutes before breakfast on Mondays"]
    ]) {
      const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "call", semanticClass: "counsel", display: "Call" },
        sourceText: "", span: { start: 0, end: 0 }, args: [
          { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic", i18n: { en: "the clinic" } },
          { role: AdviceArgumentRole.Time, text: label, normalized: "CM", relation: AdviceRelation.Before,
            quantity: { value: 15, unit: "min" }, i18n: { en: label } }
        ]
      }] };
      const row = { extension: [buildInstructionGraphExtension(graph)!],
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: { ...day, timeOfDay: ["08:00:00"] } } };
      for (const input of forms(row)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        const action = member.syntax!.instructionGraph!.actions.find(item => item.predicate.lemma === "call")!;
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject({
          text: label, normalized: "CM", relation: AdviceRelation.Before,
          quantity: { value: 15, unit: "min" }, i18n: { en: label }
        });
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        once(text, "call the clinic");
        once(text, phrase);
        once(text, "15 minutes");
        expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(input).toStrictEqual(before);
      }
    }
  });
});
