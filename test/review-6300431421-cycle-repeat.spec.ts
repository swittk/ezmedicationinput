import { describe, expect, it } from "vitest";
import { formatSig, hasUntranslatedText, importCanonicalCourse, parseSig } from "../src";
import type { FhirDosage, FhirR6DosageInstruction } from "../src";
import * as release626347 from "../src";
import { cycleDayConstraintExtension } from "../src/fhir";

describe("FULL6294756902 procedure and course ownership", () => {
  function views(source: string) {
    const result = parseSig(source, { locale: "en" });
    const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    return [result.meta.canonical.course!, json(release626347.toFhirR5Dosages(result.fhir, result.course)), json(result.fhirNext!)];
  }

  it("FULL6300431421 I16 covers a matching cycle count and retains independent qualifications", () => {
    const source = "Take 1 tablet on days 1-5 of the menstrual cycle for 3 cycles";
    for (const input of views(source)) {
      const before = structuredClone(input);
      const days=importCanonicalCourse(input).stages[0].administrations[0].cycleDays!;
      expect(days).toMatchObject({cycles:3,reason:"missing-cycle-length",
        cycleConcept:{system:"https://www.nlm.nih.gov/mesh",code:"D008597"}});
      // The five selected ordinals matter, not whether the wire encodes
      // five scalars or one genuine closed interval.
      for(const d of days.days)expect(d>=1&&d<=5).toBe(true);
      for(const range of days.dayRanges??[])expect(range.low>=1&&range.high<=5&&range.low<=range.high).toBe(true);
      for(let d=1;d<=5;d++)expect(days.days.includes(d)||days.dayRanges?.some(r=>r.low<=d&&r.high>=d)).toBe(true);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en).toBe("Take 1 tablet orally; On days 1-5 of the menstrual cycle; Unresolved cycle timing (3 cycles).");
      expect.soft(th).toBe("รับประทานครั้งละ 1 เม็ด; ใช้ในวันที่ 1-5 ของรอบเดือน; ยังระบุเวลาในรอบไม่ได้ (3 รอบ).");
      expect.soft(hasUntranslatedText(input, "th")).toBe(false);
      expect(input).toStrictEqual(before);
    }
    // Supply independent records, including an unresolved schedule without a separate Timing.
    for (const suffix of [" for 3 cycles", " for 4 cycles", " for 3 cycles after confirmation"]) {
      const retained = "on days 1-5 of the menstrual cycle" + suffix;
      const modifier = cycleDayConstraintExtension({ days: [1, 2, 3, 4, 5], cycles: 3,
        cycleConcept: { system: "https://www.nlm.nih.gov/mesh", code: "D008597" },
        reason: "missing-cycle-length", sourceText: retained });
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], modifierExtension: [modifier] };
      const r6: FhirR6DosageInstruction = JSON.parse(JSON.stringify({ step: [{ component: [row] }] }));
      for (const input of [row, r6, importCanonicalCourse(row), importCanonicalCourse(r6)]) {
        const before = structuredClone(input);
        const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(text).toContain("วันที่ 1-5");
        expect(text).toContain("ยังระบุเวลาในรอบไม่ได้ (3 รอบ)");
        if (suffix === " for 3 cycles") expect(text).not.toContain(retained);
        else expect(text).toContain(retained);
        expect(hasUntranslatedText(input, "th")).toBe(suffix !== " for 3 cycles");
        expect(input).toStrictEqual(before);
      }
    }
  });
});
