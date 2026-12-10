import { describe, expect, it } from "vitest";
import { FhirPeriodUnit, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages,
  withPrimitiveTranslation as q627886Translation, type FhirDosage } from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  fresh(parsed.meta.canonical.course!),
  fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
  fresh(parsed.fhirNext)
];

describe("FULL6278860982 selected clinical wording and provider boundaries", () => {
  const day = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const left = { system: "http://snomed.info/sct", code: "1290031003", display: "Structure of left eye proper" };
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

  it("I11 selects a Coding-owned site label without replacing whole left-eye wording", () => {
    const exact = "lower conjunctival sac of the left eye", whole = "left eye below the blue mark";
    const coding = { ...left, _display: regional("en", "left eye", "en-GB", exact) };
    for (const [site, expected] of [
      [{}, exact],
      [{ text: whole }, whole],
      [{ text: "left eye", _text: q627886Translation(undefined, "en", whole) }, whole]
    ] as const) {
      const row = { site: { ...site, coding: [coding] }, timing: { repeat: day },
        method: { text: "Instill" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] };
      for (const input of forms(row)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.target?.coding?.[0]).toMatchObject(left);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        expect(member.schedule?.recurrence).toMatchObject(day);
        for (const style of ["short", "long"] as const) {
          const rendered = formatSig(input, style, { locale: "en-GB", realizationMode: "normalized" });
          once(rendered, expected);
          once(rendered, "left eye");
          once(rendered, "1 drop");
          expect(rendered).not.toContain(expected === whole ? exact : whole);
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("O02 selects complete Thai left-eye wording before the Coding display", () => {
    const exact = "ถุงเยื่อบุตาล่างของตาซ้าย";
    const options = { siteCodeSelections: { canonical: "left eye", resolution: {
      text: "left eye", coding: left, i18n: { th: "ตาซ้าย", "th-TH": exact }
    } } };
    const saved = structuredClone(options);
    const parsed = parseSig("Instill 1 drop into the left eye daily", options);
    const coding = { ...left, _display: regional("th", "ตาซ้าย", "th-TH", exact) };
    const row = { method: { text: "Instill" }, timing: { repeat: day },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] };
    for (const [inputs, expected] of [
      [views(parsed), exact],
      [forms({ ...row, site: { coding: [coding] } }), exact],
      [forms({ ...row, site: { text: "left eye", _text: q627886Translation(undefined, "th", "ตาซ้าย"), coding: [coding] } }), "ตาซ้าย"]
    ] as const) {
      for (const input of inputs) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.target?.coding?.[0].code).toBe(left.code);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, { locale: "th-TH", realizationMode: "normalized" });
          once(text, expected);
          once(text, "ตาซ้าย");
          if (expected !== exact) expect(text).not.toContain(exact);
        }
        expect(input).toStrictEqual(before);
      }
    }
    expect(options).toStrictEqual(saved);
  });
});
