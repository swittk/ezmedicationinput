import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit } from "../src/types";

const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 1, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

describe("physical retention and medication withholding", () => {
  it.each([
    ["Hold the bottle if dizzy.", "ถือขวดถ้าเวียนศีรษะ."],
    ["Do not hold the bottle if dizzy.", "ห้ามถือขวดถ้าเวียนศีรษะ."],
    ["Hold the bottle for 10 seconds.", "ถือขวด 10 วินาที."],
    ["Hold the bottle in the right hand.", "ถือขวดในมือขวา."],
    ["Do not hold the bottle in the right hand.", "ห้ามถือขวดในมือขวา."],
    ["Hold the bottle with both hands.", "ถือขวดด้วยมือทั้งสองข้าง."],
    ["Hold the syringe if dizzy.", "ถือกระบอกฉีดยาถ้าเวียนศีรษะ."],
    ["Hold the inhaler if dizzy.", "ถือยาสูดพ่นถ้าเวียนศีรษะ."],
    ["Hold breath for 10 seconds.", "กลั้นหายใจ 10 วินาที."]
  ])("retains the physical participant and local adjunct in %s", (source, th) => {
    const p = parseSig(source);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions[0].predicate.semanticClass).toBe("retain");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
      expect(input).toStrictEqual(view);
    }
  });

  it.each(["Hold", "Do not hold"])("keeps %s the bottle independent of dose eligibility", action => {
    const p = parseSig("Take 1 tablet at 08:00 daily; " + action + " the bottle if dizzy.");
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view);
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.predicate).toBeUndefined();
      expect(m.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: "container", conceptId: "bottle" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(action + " the bottle if dizzy.");
      for (const active of [true, false]) {
        const opts = { ...query, evaluateCondition: () => active };
        expect(nextDueDoses(input, opts)).toEqual(["2027-01-04T08:00:00+00:00"]);
        expect(calculateTotalUnits({ ...opts, dosage: input }).totalUnits).toBe(1);
      }
      expect(input).toStrictEqual(view);
    }
  });
});
