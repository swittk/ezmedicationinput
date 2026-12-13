import { describe, expect, it } from "vitest";
import {
  parseSig, importCanonicalCourse, toFhirR5Dosages,
  calculateTotalUnits, FhirPeriodUnit
} from "../src";

const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (source: string, options?: Parameters<typeof parseSig>[1]) => {
  const parsed = parseSig(source, options);
  return [parsed.meta.canonical.course!, wire(toFhirR5Dosages(parsed.fhir, parsed.course)), wire(parsed.fhirNext)];
};
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
};

describe("Selected finding and paired course duration", () => {
  it.each(["you have a rash", "rash", "fever or you have a rash"])(
    "ends the recognized observation before the prospective course in %s", phrase => {
      for (const dosage of views("Take 1 tablet daily only when " + phrase + " for the next 2 days")) {
        const a = importCanonicalCourse(dosage).stages[0].administrations[0];
        const state = a.predicate?.kind === "any" ? a.predicate.conditions[1] : a.predicate;
        expect(state).toMatchObject({ kind: "state", name: phrase === "rash" ? "rash" : "you have a rash",
          finding: { code: "271807003" } });
        const length = a.schedule?.recurrence?.courseLength;
        expect([length?.value, length?.code ?? length?.unit]).toEqual([2, "d"]);
      }
    });

  it.each(["you have flurg for the next 2 days", "you have a rash for 2 days"])(
    "keeps unrecognized or historical wording in %s", observation => {
      const a = parseSig("Take 1 tablet daily only when " + observation)
        .meta.canonical.course!.stages[0].administrations[0];
      expect(a.predicate).toMatchObject({ kind: "state", name: observation });
      expect(a.predicate).not.toHaveProperty("finding");
      expect(a.schedule?.recurrence?.courseLength).toBeUndefined();
    });

  it.each(["1 วันครึ่งและ 2 วันครึ่ง", "1 วันครึ่ง และ 2 วันครึ่ง", "๑ วันครึ่งกับ ๒ วันครึ่ง"])(
    "retains both day endpoints of %s", range => {
      for (const dosage of views("กิน 1 เม็ด ทุก 8 ชั่วโมง นานระหว่าง " + range)) {
        const a = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(a.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(a.asNeeded).toBeFalsy();
        const recurrence = a.schedule?.recurrence, bounds = recurrence?.courseLengthRange;
        expect(recurrence).toMatchObject({ period: 8, periodUnit: "h" });
        expect([bounds?.low?.value, bounds?.low?.code ?? bounds?.low?.unit,
          bounds?.high?.value, bounds?.high?.code ?? bounds?.high?.unit]).toEqual([1.5, "d", 2.5, "d"]);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(8);
      }
    });

  it("keeps a final opaque state in the guard after an earlier recognized finding", () => {
    const source = "Take 1 tablet daily only when fever or blorx for the next 2 days";
    const a = parseSig(source).meta.canonical.course!.stages[0].administrations[0];
    expect(a.predicate).toMatchObject({ kind: "any", conditions: [
      { name: "fever" }, { name: "blorx for the next 2 days" }
    ] });
    expect(a.schedule?.recurrence?.courseLength).toBeUndefined();
  });
});
