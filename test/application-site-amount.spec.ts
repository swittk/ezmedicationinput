import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import { parseClauseSign } from "../src/parser";

describe("application site and amount", () => {
  it.each([
    "ทา 1 ปั๊ม บริเวณเข่าข้างละ วันละ 2 ครั้ง.",
    "ทาเข่าข้างละ 1 ปั๊ม วันละ 2 ครั้ง."
  ])("keeps anatomical and quantitative daughters separate in %s", source => {
    const options = { locale: "th" };
    const sign = parseClauseSign(source, options);
    const frame = sign.synsem.valence.instructionActions![0];
    expect(frame.args.map(arg => arg.role).sort()).toEqual(["amount", "site"]);
    for (const arg of frame.args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    expect(sign.synsem.valence.site).toMatchObject({ text: "both knees", administrationTargetCount: 2 });
    const parsed = parseSig(source, options);
    for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages[0].administrations[0]).toMatchObject({
        target: { text: "both knees", coding: [{ code: "36701003" }] },
        amounts: [{ quantity: { value: 1, unit: "pump" } }], doseAllocation: "per-target", targetCount: 2
      });
      expect(calculateTotalUnits({ dosage: course, durationValue: 2, durationUnit: "d",
        orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(8);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Apply 1 pump twice daily to each of the knees.");
    }
  });

  it("retains the registered Site when a generated per-dose label puts it after the Amount", () => {
    const parsed = parseSig("Apply 1 g to the cheek.");
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(structuredClone(value), "long", { locale, realizationMode: "normalized" });
        const fresh = parseSig(text, { locale });
        for (const wire of [fresh.meta.canonical.course!, fresh.fhir, fresh.fhirNext, toFhirR5Dosages(fresh.fhirNext)]) {
          const member = importCanonicalCourse(structuredClone(wire)).stages[0].administrations[0];
          expect(member.target?.coding?.[0].code).toBe("60819002");
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
        }
      }
    }
  });

  it("retains a measured product alongside its independently governed site", () => {
    const parsed = parseSig("Apply 1 pump of cream to both knees daily");
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("1 pump cream");
    expect(parsed.meta.canonical.course!.stages[0].administrations[0].target?.text).toBe("both knees");
  });
});
