import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it("keeps a measured preparation and its clock off the administration schedule across terminal delimiters", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  for (const source of ["Dilute 1 mL at 08:00", "Dilute 1 mL at 08:00.", "Dilute 1 mL at 08:00!"]) {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Dilute 1 mL at 08:00:00.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("เจือจาง 1 มิลลิลิตร เวลา 08:00:00.");
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  }
});
