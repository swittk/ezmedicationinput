import { describe, expect, it } from "vitest";
import {
  areDosagesEquivalent, combineMultilingualDosages, compareDosages, formatSig,
  importCanonicalCourse, toFhirR5Dosages
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("public dosage comparison", () => {
  describe("selected observation qualifiers", () => {
    const counted = (count: number, consecutive = false, concept = "missed-medication-dose") => {
      const condition = { code: { text: "missed doses" }, text: "missed doses", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "missed doses" },
          { url: "text", valueString: "missed doses" }, { url: "expected", valueBoolean: true },
          { url: "wording", extension: [
            { url: "role", valueCode: "condition" }, { url: "text", valueString: "missed doses" },
            { url: "conceptId", valueString: concept },
            ...(consecutive ? [{ url: "component", extension: [
              { url: "role", valueCode: "qualifier" }, { url: "text", valueString: "consecutive" }
            ] }] : []),
            { url: "quantity", extension: [
              { url: "value", valueDecimal: count }, { url: "unit", valueString: concept === "missed-medication-dose" ? "dose" : "tab" }
            ] }
          ] }
        ] }]
      }] };
      return { step: [{ component: [{ condition: [condition],
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] }] }] };
    };
    const forms = (count: number) => {
      const order = counted(count);
      return [order, importCanonicalCourse(order), fresh(toFhirR5Dosages(order))];
    };
    const clinical = { mode: "clinical" } as const;

    it("compares the missed dose count before accepting identical labels", () => {
      for (const [x, y] of [[2, 3], [3, 2]]) {
        const left = forms(x), same = forms(x), right = forms(y);
        for (let i = 0; i < left.length; i++) {
          const en = left[i], th = right[i];
          expect(formatSig(en, "long", { locale: "en", realizationMode: "normalized" })).toContain(`miss ${x} doses`);
          expect(formatSig(th, "long", { locale: "th", realizationMode: "normalized" })).toContain(`ลืมยา ${y} ครั้ง`);
          expect.soft(compareDosages(en, same[i], clinical).status).toBe("equivalent");
          expect.soft(combineMultilingualDosages({ en, th: same[i] }).ok).toBe(true);
          expect.soft(compareDosages(en, th, clinical).status).toBe("different");
          expect.soft(areDosagesEquivalent(en, th, clinical)).toBe(false);
          expect.soft(combineMultilingualDosages({ en, th }).ok).toBe(false);
        }
      }
    });

    it("keeps a consecutive requirement and the counted medication concept distinct", () => {
      const pair = counted(2, true);
      expect(formatSig(pair, "long", { locale: "en", realizationMode: "normalized" })).toContain("2 consecutive doses");
      expect(formatSig(pair, "long", { locale: "th", realizationMode: "normalized" })).toContain("2 ครั้งติดต่อกัน");
      expect.soft(compareDosages(pair, counted(2, true), clinical).status).toBe("equivalent");
      for (const [en, th] of [[pair, counted(2)],
          [counted(2, false, "missed-hormone-tablet"), counted(2, false, "missed-contraceptive-pill")]]) {
        expect.soft(compareDosages(en, th, clinical).status).toBe("different");
        expect.soft(combineMultilingualDosages({ en, th }).ok).toBe(false);
      }
    });

    it("distinguishes standing from seated dizziness with the same English finding", () => {
      const source = (thai: string, locale: string) => {
        const valueCoding = { system: "urn:clinic:observations", code: "dizziness", display: "Dizziness" };
        const condition = { code: { text: "dizziness" }, text: "dizziness", extension: [{
          url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
          extension: [{ url: "predicate", extension: [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
            { url: "text", valueString: "dizziness" }, { url: "expected", valueBoolean: true },
            { url: "finding", valueCoding }, { url: "wording", extension: [
              { url: "role", valueCode: "condition" }, { url: "text", valueString: "dizziness" },
              { url: "coding", valueCoding }, { url: "translation", extension: [
                { url: "locale", valueCode: locale }, { url: "text", valueString: thai }
              ] }
            ] }
          ] }]
        }] };
        return { step: [{ component: [{ condition: [condition],
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] }] }] };
      };
      const standing = "เวียนศีรษะขณะยืน", seated = "เวียนศีรษะขณะนั่ง";
      for (const [a, b] of [[standing, seated], [seated, standing]]) {
        for (const [l, r] of [["th", "th"], ["th", "th-TH"], ["th-TH", "th"]]) {
          const left = source(a, l), right = source(b, r);
          expect(formatSig(left, "long", { locale: r, realizationMode: "normalized" })).toContain(a);
          expect(formatSig(right, "long", { locale: l, realizationMode: "normalized" })).toContain(b);
          expect.soft(compareDosages(left, source(a, r), { mode: "clinical" }).status).toBe("equivalent");
          expect.soft(compareDosages(left, right, { mode: "clinical" }).status).toBe("indeterminate");
        }
      }
    });

  });
});
