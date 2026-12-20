import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src/index";

function fresh<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

describe("registered marked Amount with independently selected cadence and rate", () => {
  it.each([
    ["Take a total of 6 tablets every 24 hours in 3 divided doses", 2, "tab", 3, 24, undefined],
    ["Inject a total of 6 units every 24 hours in 3 divided doses", 2, "U", 3, 24, undefined],
    ["Infuse a total of 120 mL in 3 divided doses every 8 hours at 30 mL/hr", 40, "mL", 3, 8, 30],
    ["Infuse a total of 200 mL every 24 hours in 4 divided doses at 40 mL/hr", 50, "mL", 4, 24, 40]
  ])("retains the authored Amount and its other measured dependencies: %s",
    (source, value, unit, frequency, period, rate) => {
      const parsed = parseSig(source);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], amounts = member.amounts;
        expect(amounts).toHaveLength(1);
        expect(amounts![0].quantity).toMatchObject({ value, unit });
        if (rate === undefined) expect(amounts![0].rate).toBeUndefined();
        else expect(amounts![0].rate).toMatchObject({ value: rate, unit: "mL/h" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency, period, periodUnit: "h" });
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
    });

  it("does not transport the measured Amount across a closed source boundary", () => {
    const source = "Infuse a total of 200 mL every 24 hours in 4 divided doses. Take 1 tablet daily";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts![0].quantity).toMatchObject({ value: 50, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 4, period: 24, periodUnit: "h" });
      expect(members[1].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[1].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });
});
