import { describe, expect, it } from "vitest";
import * as release626347 from "../src";
import {
  FhirPeriodUnit, formatSig, getInstructionActionLocaleAdapter, getPrimitiveTranslation,
  importCanonicalCourse, parseSig, projectCanonicalCourse, registerInstructionActionLocaleAdapter,
  withPrimitiveTranslation, type FhirDosage, type FhirR6DosageInstruction, type MultilingualDosageInput
} from "../src";

describe("FULL6290763737 independent actions and condition fields", () => {
  type Field = release626347.FhirExtension;
  const fresh = <T>(input: unknown): T => JSON.parse(JSON.stringify(input));
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const dose = () => ({ timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });
  const independent = (fields: Field[]): FhirR6DosageInstruction => fresh({ step: [{ component: [{
    ...dose(), condition: [{ text: "Monitoring", extension: [
      group("urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic", group("predicate", ...fields))
    ] }]
  }] }] });

  it("compares the sided finding even when the condition uses repeated Coding fields", () => {
    const eye = (id: string, url = "argumentCoding", second?: string) => {
      const finding = (value: string): Field => ({ url, valueCoding: { system: "urn:clinic:eye-pain", code: value } });
      return independent([code("kind", "state"), str("name", "eye pain"), str("text", "eye pain"),
        { url: "expected", valueBoolean: true }, group("wording", code("role", "condition"), str("text", "eye pain"),
          finding(id), ...(second ? [finding(second)] : []))]);
    };
    const left = eye("left"), right = eye("right"), saved = structuredClone([left, right]);
    for (const [a, b, side] of [[left, right, "left"], [right, left, "right"]] as const) {
      const member = importCanonicalCourse(a).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({
        kind: "state", name: "eye pain", expected: true,
        wording: { codings: [{ system: "urn:clinic:eye-pain", code: side }] }
      });
      // These are wording Codings without an independently asserted finding.
      const clinical = release626347.compareDosages(a, b);
      expect(clinical.differences.some(difference => difference.reason === "input")).toBe(false);
      expect(clinical.status).toBe("indeterminate");
      expect(release626347.combineMultilingualDosages({ en: a, th: b }).ok).toBe(false);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(false);
      expect(release626347.compareDosages(a, b, { policy: { unknownContent: "exact" } }).status)
        .toBe("different");
    }
    expect([left, right]).toStrictEqual(saved);
    for (const [a, b, equal] of [
      [eye("left"), eye("left", "coding"), true],
      [eye("left"), eye("left", "argumentCoding", "right"), false]
    ] as const) {
      const before = structuredClone([a, b]);
      expect(release626347.combineMultilingualDosages({ en: a, th: b }).ok).toBe(equal);
      expect(release626347.combineMultilingualDosages({ en: b, th: a }).ok).toBe(equal);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(equal);
      expect(release626347.areDosagesEquivalent(b, a)).toBe(equal);
      expect([a, b]).toStrictEqual(before);
    }
  });
});

const SNOMED = "http://snomed.info/sct";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6294756902 selected directions and translation coverage", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const morning = { ...dose, timing: { repeat: { ...daily, timeOfDay: ["08:00:00"] } } };
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const label = (english: string, thai?: string) => {
    const source = withPrimitiveTranslation(undefined, "en", english);
    return thai ? withPrimitiveTranslation(source, "th", thai) : source;
  };
  function check(wire: FhirDosage | FhirR6DosageInstruction, inspect: (input: MultilingualDosageInput) => void) {
    const saved = structuredClone(wire), native = importCanonicalCourse(wire), prior = structuredClone(native);
    inspect(wire);
    inspect(native);
    expect(wire).toStrictEqual(saved);
    expect(native).toStrictEqual(prior);
  }

  it("FULL6300431421 I15 retains the side of a local eye selection in exported translations", () => {
    const coding = { system: "urn:clinic:sites", code: "left-eye" };
    for (const thai of ["ตา", "ตาซ้าย", "บริเวณที่แพทย์ระบุ"]) {
      const parsed = parseSig("Instill 1 drop into the left eye daily", {
        siteCodeSelections: { canonical: "left eye", resolution: { text: "left eye", coding, i18n: { th: thai } } }
      });
      const projection = projectCanonicalCourse(parsed.meta.canonical.course!);
      for (const site of [projection.fhir[0].site, projection.fhirNext.step![0].component![0].site?.concept]) {
        expect(site?.coding?.[0]).toMatchObject(coding);
        expect(site?.text).toBe("left eye");
        expect(getPrimitiveTranslation(site?._text, "th")).toBe(thai === "ตา" ? "ตาซ้าย" : thai);
      }
    }
  });

  it("FULL6300431421 B02 retains the whole left hand restriction when the modifier provider declines", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    const row = { ...morning, site: { text: "left hand", _text: label("hand only"),
      coding: [{ system: SNOMED, code: "85562004", display: "Hand" }] } };
    const wire: FhirDosage = fresh(row);
    try {
      for (const accepted of [false, true]) {
        const calls: string[] = [];
        registerInstructionActionLocaleAdapter({ ...stock, bodySiteNominalModifiers(head, modifiers) {
          calls.push(head + " " + modifiers.join(" "));
          return accepted ? head + " alone" : "";
        } });
        check(wire, input => {
          calls.length = 0;
          const text = formatSig(input, "long", en);
          expect(text).toContain(accepted ? "left hand alone" : "left hand only");
          expect(calls).toContain("left hand only");
        });
      }
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
  });


  it("retains a right site in both translations without changing the independent clinic display", () => {
    const coding = { system: "urn:clinic:sites", code: "clinic-11" };
    const selection = { canonical: "right eye", resolution: {
      text: "right eye", coding, i18n: { th: "ตา", en: "eye" }
    } };
    const before = structuredClone(selection);
    const parsed = parseSig("Instill 1 drop into the right eye daily", { siteCodeSelections: selection });
    const course = parsed.meta.canonical.course!;
    const projection = projectCanonicalCourse(course);
    for (const site of [projection.fhir[0].site, projection.fhirNext.step![0].component![0].site?.concept]) {
      expect(site?.coding?.[0]).toMatchObject(coding);
      expect(site?.text).toBe("right eye");
      expect(getPrimitiveTranslation(site?._text, "en")).toBe("right eye");
      expect(getPrimitiveTranslation(site?._text, "th")).toBe("ตาขวา");
      expect(getPrimitiveTranslation(site?.coding?.[0]._display, "en")).toBe("eye");
      expect(getPrimitiveTranslation(site?.coding?.[0]._display, "th")).toBe("ตา");
    }
    for (const input of [course, projection.fhir, projection.fhirNext]) {
      expect(formatSig(input, "long", en)).toContain("right eye");
      expect(formatSig(input, "long", { ...en, locale: "th" })).toContain("ตาขวา");
    }
    expect(selection).toStrictEqual(before);
  });
});
