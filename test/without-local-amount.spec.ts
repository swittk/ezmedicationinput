import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src/index";
import { AdviceArgumentRole, type ParseOptions } from "../src/types";

describe("Amounts on an administration and its accompaniment", () => {
  function check(source: string, advice: string, en: string, th: string | RegExp, options: ParseOptions = { locale: "en" }) {
    const parsed = parseSig(source, options);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(clause.additionalInstructions?.map(row => row.text)).toEqual([advice]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].method?.text).toBe("Take");
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      const projected = projectCanonicalCourse(course);
      for (const rows of [projected.fhir, toFhirR5Dosages(projected.fhirNext)]) {
        expect(rows.flatMap(dose => dose.additionalInstruction?.map(item => item.text) ?? [])).toEqual([advice]);
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (typeof th === "string") expect(thai).toBe(th);
      else expect(thai).toMatch(th);
    }
    return clause.additionalInstructions![0].frames?.[0];
  }

  it("mentions the tablet once and retains milk on the local instruction", () => {
    const local = check("Take 1 tablet without milk.", "Take without milk",
      "Take 1 tablet orally. Take without milk.", "รับประทานครั้งละ 1 เม็ด. รับประทาน โดยไม่ นม.");
    expect(local?.args).toMatchObject([{ role: "substance", relation: "without", conceptId: "milk" }]);
  });

  it("retains a separate measured companion", () => {
    check("Take 1 tablet without 200 mL of milk.", "Take without 200 ml of milk",
      "Take 1 tablet orally. Take without 200 ml of milk.", /^รับประทานครั้งละ 1 เม็ด\. (?:without|.*ไม่).*200\s*(?:mL|มล).*?(?:milk|นม)\.$/i);
  });

  it("keeps the quantity of an independent prohibition", () => {
    check("Take 1 tablet daily. Do not take 2 tablets without milk.", "Do not take 2 tablets without milk",
      "Take 1 tablet orally once daily. Do not take 2 tablets without milk.",
      "รับประทานครั้งละ 1 เม็ด วันละครั้ง. ห้ามรับประทาน 2 เม็ดโดยไม่มีนม.");
  });

  it("keeps the caller's selected substance on the local instruction", () => {
    const local = check("Take 1 tablet without clinic menu.", "Take without clinic menu",
      "Take 1 tablet orally. Take without clinic menu.", "รับประทานครั้งละ 1 เม็ด. รับประทาน โดยไม่ clinic menu.", {
        locale: "en", instructionConceptMap: {
          "clinic menu": { role: AdviceArgumentRole.Substance, code: "menu", display: "clinic menu" }
        }
      });
    expect(local?.args).toMatchObject([{ role: "substance", relation: "without", conceptId: "menu" }]);
  });
});
