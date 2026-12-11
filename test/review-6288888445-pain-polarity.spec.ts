import { describe, expect, it } from "vitest";

import { FhirPeriodUnit, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages, type CanonicalCourse } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function views(course: CanonicalCourse) {
  const projected = projectCanonicalCourse(course);
  return [course, fresh(toFhirR5Dosages(projected.fhirNext)), fresh(projected.fhirNext)];
}

const preview = (input: Parameters<typeof formatSig>[0], locale: string) =>
  formatSig(input, "long", { locale, realizationMode: "normalized" });

describe("FULL6252731992 Thai selected pain polarity", () => {
  it.each(["if", "unless"] as const)("B09 gives the selected %s pain relation its Thai polarity", lead => {
    const source = "Gargle 10 mL BID for 30 seconds " + lead + " pain";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input), course = importCanonicalCourse(input), beforeCourse = structuredClone(course);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(Boolean(member.asNeeded)).toBe(lead === "if");
      const th = preview(input, "th");
      if (lead === "if") {
        expect(member.syntax?.prn?.reason?.coding).toMatchObject({ system: "http://snomed.info/sct", code: "22253000" });
        const affirmative = /(?:^|\s)ใช้เมื่อปวด(?=[.;]|$)/u;
        expect("ไม่ใช้เมื่อปวด.").not.toMatch(affirmative);
        expect(th).toMatch(affirmative);
        expect(th).not.toMatch(/เว้นแต่[^.;]*(?:ปวด|pain)/u);
      } else {
        expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "pain", expected: true, text: "pain" } });
        expect(th).toMatch(/เว้นแต่[^.;]*(?:ปวด|pain)/u);
        expect(th).toMatch(/เว้นแต่\s*(?:ปวด|pain)(?=[.;]|$)/u);
        const gargleUnlessPain = /^กลั้วคอ[^.;\n]*เว้นแต่\s*(?:ปวด|pain)(?=[.;]|$)/u;
        expect("ห้ามกลั้วคอ 10 มิลลิลิตร นาน 30 วินาที วันละ 2 ครั้ง เว้นแต่ pain.").not.toMatch(gargleUnlessPain);
        expect(th).toMatch(gargleUnlessPain);
        expect(th).not.toMatch(/(?:ใช้)?เมื่อ\s*(?:ปวด|pain)/iu);
      }
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(beforeCourse);
    }
    expect(parsed).toStrictEqual(saved);
  });
});
