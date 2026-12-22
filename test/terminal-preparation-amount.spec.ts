import { expect, it } from "vitest";
import { calculateTotalUnits, parseSig, toFhirR5Dosages } from "../src";
import { expectClockedDilution } from "./helpers/expect-clocked-dilution";

it("keeps a measured preparation and its clock off the administration schedule across terminal delimiters", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  for (const source of ["Dilute 1 mL at 08:00", "Dilute 1 mL at 08:00.", "Dilute 1 mL at 08:00!"]) {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const r6 = structuredClone(parsed.fhirNext);
    expect(["", source.endsWith("!") ? "!" : ""]).toContain(parsed.meta.leftoverText ?? "");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6, toFhirR5Dosages(r6)]) {
      const before = JSON.stringify(input);
      expectClockedDilution(input, source);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  }
});
