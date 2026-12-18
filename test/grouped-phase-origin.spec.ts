import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("fronted treatment origin at an independent measured boundary", () => {
  it.each([
    "From day 4 take 2 tablets PO BID; take 1 tablet PO at bedtime",
    "From day 4 inhale 2 puffs BID; inhale 1 puff at bedtime",
    "From day 4 instill 2 drops OD BID; instill 1 drop OS BID",
  ])("keeps the onset on its own measured phase: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const roundTrip = (value: unknown) => JSON.parse(JSON.stringify(value));
    for (const representation of [parsed.meta.canonical.course!, roundTrip(parsed.fhir),
      roundTrip(parsed.fhirNext), roundTrip(toFhirR5Dosages(parsed.fhirNext))]) {
      const members = importCanonicalCourse(representation).stages[0].administrations;
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([2, 1]);
      expect(members[0].phaseStart).toMatchObject({
        anchor: "treatment-day-start", displacement: { value: 3, unit: "d" },
      });
      expect(members[1].phaseStart).toBeUndefined();
      expect(members[1].phaseEnd).toBeUndefined();
    }
  });
});
