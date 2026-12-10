import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

describe("anatomical recipient of an explicitly linked calendar hold", () => {
  const regimen = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. ";
  const first = "Skip the drops in the right eye on Mondays";
  const second = "skip the drops in the right eye on Fridays";
  const query = { orderedAt: "2026-11-23T00:00:00Z", from: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 20 };
  const expected: string[] = [];
  for (let day = 23; day <= 29; day++) {
    if (day !== 23 && day !== 27) expected.push(`2026-11-${day}T08:00:00+00:00`);
    expected.push(`2026-11-${day}T20:00:00+00:00`);
  }

  it.each(["", " May cause drowsiness.", " Do not drive."])(
    "applies both holds to the earlier recipient with the authored suffix '%s'", suffix => {
      const program = first + ", then " + second + "." + suffix;
      const parsed = parseSig(regimen + program, { locale: "en" });
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const before = JSON.stringify(input);
        expect(nextDueDoses(input, query)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 12, unit: "drop" });
        const members = importCanonicalCourse(input).stages[0].administrations;
        const owner = members.find(item => item.syntax?.instructionGraph?.actions.length);
        expect(owner?.patientInstruction).toBe(program.slice(0, -1));
        expect(owner?.syntax?.instructionGraph?.relations).toMatchObject([
          { kind: "then", fromActionIndex: 0, toActionIndex: 1 }
        ]);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  );
});
