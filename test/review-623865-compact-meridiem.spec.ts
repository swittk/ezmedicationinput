import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";
import { englishCompactClockLexeme } from "../src/lexer/locales/en";

const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
  eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" } };

describe("FULL623865 complete selected timing owners", () => {
  for (const [token, clock] of [
    ["8p.m.", "20:00:00"],
    ["8a.m.", "08:00:00"],
    ["12a.m.", "00:00:00"],
    ["12p.m.", "12:00:00"],
    ["8:15p.m.", "20:15:00"]
  ] as const) {
    it(`B02-${token}`, () => {
      const source = "Take 1 tablet at " + token;
      const parsed = parseSig(source, { locale: "en" }), original = structuredClone(parsed);
      const inputs = [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext];
      for (const input of inputs) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence?.clocks).toEqual([clock]);
        expect(nextDueDoses(input, query)).toEqual([1, 2].map(day => `2027-01-0${day}T${clock}+00:00`));
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    });
  }

  it("requires the whole compact clock token and preserves fractional seconds", () => {
    expect(englishCompactClockLexeme("8:15:00.250P.M.")).toBe("8:15:00.250 pm");
    expect(englishCompactClockLexeme("8p.m")).toBe("8:00 pm");
    expect(englishCompactClockLexeme("8AM")).toBe("8:00 am");
    expect(englishCompactClockLexeme("8pm")).toBe("8:00 pm");
    for (const value of ["1e-8", "1e8p.m.", "8p.m.g", "8p.m./mg", "A8a.m.", "8p..m.", "8.5mg"])
      expect(englishCompactClockLexeme(value)).toBeUndefined();
  });
});
