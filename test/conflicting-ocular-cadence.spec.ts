import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  type FhirDosage
} from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 8,
  frequencyDefaults: {
    byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
  }
};
const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course, fresh(parsed.fhir), fresh(parsed.fhirNext)];
}

describe("conflicting timing beside a measured nonocular dose", () => {
  it("retains both authored frequencies and the later phase for review in native, R5 and R6", () => {
    const parsed = parseSig("1 tablet OD BID x3d then TID");
    const original = JSON.stringify(parsed);
    expect(parsed.warnings).toContainEqual(expect.stringContaining("Unresolved schedule"));
    for (const label of [parsed.longText, parsed.shortText, parsed.items[0].longText, parsed.items[0].shortText,
      parsed.fhir[0].text, parsed.fhirNext.step?.[0].component[0].text]) {
      expect(label).toContain("Timing requires review");
      expect(label).toContain("OD BID");
      expect(label).not.toMatch(/instill|right eye|twice daily/i);
    }
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const [first, next] = course.stages.map(stage => stage.administrations[0]);
      for (const member of [first, next]) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.target).toBeUndefined();
        expect(member.route).toBeUndefined();
      }
      expect(first.schedule?.code).toMatchObject({ text: "OD BID", coding: [{ code: "QD" }] });
      expect(first.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d",
        courseLength: { value: 3 } });
      const length = first.schedule?.recurrence?.courseLength;
      expect(length?.code ?? length?.unit).toBe("d");
      expect(next.schedule?.recurrence).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/1 tablet.*3 days.*Timing requires review.*QD.*2 administrations.*OD BID.*Then.*three times daily/i);
      expect(th).toMatch(/1 เม็ด.*3 วัน.*ต้องตรวจสอบช่วงเวลา.*QD.*2 ครั้ง.*OD BID.*จากนั้น.*3 ครั้ง/);
      const conflict = expect.objectContaining({ code: "timing-code-repeat-conflict" });
      expect(() => nextDueDoses(input, query)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationUnit: FhirPeriodUnit.Day,
        durationValue: 14 })).toThrowError(conflict);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps an elapsed recurrence without losing the tablet or inventing a right-eye dose", () => {
    const parsed = parseSig("1 tablet OD every 12 hours");
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir[0].timing?.code?.text).toBe("OD every 12 hours");
    expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 12, periodUnit: "h" });
    for (const input of views(parsed)) {
      expect(formatSig(input, "short", { locale: "en" })).toContain("Timing requires review");
      expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({
        code: "timing-code-repeat-conflict"
      }));
    }
  });

  it("keeps an actual eye drop, an explicit ocular route and compatible daily tablets executable", () => {
    for (const source of ["1 drop OD BID x3d then TID", "1 tablet ophthalmic OD BID x3d then TID"]) {
      const eye = parseSig(source);
      expect(eye.fhir[0].site?.coding?.[0].code).toBe("1290032005");
      expect(eye.fhir[0].route?.coding?.[0].code).toBe("54485002");
      for (const input of views(eye)) {
        expect(nextDueDoses(input, query)).toHaveLength(8);
        expect(calculateTotalUnits({ dosage: input, ...query, durationUnit: FhirPeriodUnit.Day,
          durationValue: 14 }).totalUnits).toBe(39);
      }
    }
    const daily = parseSig("1 tablet OD QD x3d then BID");
    expect(daily.fhir[0].site).toBeUndefined();
    for (const input of views(daily))
      expect(calculateTotalUnits({ dosage: input, ...query, durationUnit: FhirPeriodUnit.Day,
        durationValue: 14 }).totalUnits).toBe(25);
  });

  it("requires a real standard code for review and retains independently supplied wording", () => {
    function row(system: string): FhirDosage {
      return { timing: { code: { text: "Supervised at clinic", coding: [{ system, code: "QD" }] },
        repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
    }
    for (const [system, standard] of [
      ["http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", true], ["urn:clinic:local", false]
    ] as const) {
      const supplied = row(system);
      const before = JSON.stringify(supplied);
      for (const input of [supplied, importCanonicalCourse(supplied)]) {
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(text).toContain("Supervised at clinic");
        expect(text.includes("Timing requires review")).toBe(standard);
      }
      expect(JSON.stringify(supplied)).toBe(before);
    }
  });
});
