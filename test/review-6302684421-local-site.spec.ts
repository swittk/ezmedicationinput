import { describe, expect, it } from "vitest";
import { getPrimitiveTranslation, parseSig, projectCanonicalCourse } from "../src/index";

describe("FULL6302684421 clinical meaning and translation", () => {
  it("I12 carries the authored left side through a local generic eye selection", () => {
    const coding = { system: "urn:clinic:sites", code: "left-eye" };
    for (const [text, thai, selected, translated] of [
      ["eye", "ตา", "left eye", "ตาซ้าย"],
      ["left eye", "ตาซ้าย", "left eye", "ตาซ้าย"],
      ["the specified target", "บริเวณที่แพทย์ระบุ", "the specified target", "บริเวณที่แพทย์ระบุ"]
    ]) {
      const parsed = parseSig("Instill 1 drop into the left eye daily", {
        siteCodeSelections: { canonical: "left eye", resolution: { text, coding, i18n: { th: thai } } }
      });
      const projection = projectCanonicalCourse(parsed.meta.canonical.course!);
      for (const site of [projection.fhir[0].site, projection.fhirNext.step![0].component![0].site?.concept]) {
        expect(site?.coding?.[0]).toMatchObject(coding);
        expect(site?.text).toBe(selected);
        expect(getPrimitiveTranslation(site?._text, "th")).toBe(translated);
      }
    }
  });
});
