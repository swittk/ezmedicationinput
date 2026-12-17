import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig } from "../src";

it.each([
  ["", "offset"],
  ["at least ", "offsetMin"],
  ["at most ", "offsetMax"]
] as const)("keeps the individual measured Event displacements with %s", (operator, field) => {
  for (const second of [30, 60]) {
    const parsed = parseSig("Take 1 tablet " + operator + "30 minutes before breakfast and 2 tablets " +
      operator + second + " minutes before breakfast for 2 days then take 3 tablets at the same time");
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const dosage of [
      parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))
    ]) {
      const course = importCanonicalCourse(dosage);
      const first = course.stages[0].administrations;
      expect(first).toHaveLength(2);
      expect(first[0]).toMatchObject({ amounts: [{ quantity: { value: 1 } }],
        schedule: { recurrence: { anchors: ["ACM"], [field]: 30 } } });
      expect(first[1]).toMatchObject({ amounts: [{ quantity: { value: 2 } }],
        schedule: { recurrence: { anchors: ["ACM"], [field]: second } } });
      const next = course.stages[1].administrations[0];
      expect(next.amounts?.[0]?.quantity?.value).toBe(3);
      if (second === 30) expect(next.schedule?.recurrence).toMatchObject({ anchors: ["ACM"], [field]: 30 });
      else expect(next.schedule?.recurrence?.anchors).toBeUndefined();
      const due = () => nextDueDosesDetailed(dosage, { orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 8, eventClock: { ACM: "09:00" } });
      if (field !== "offset") expect(due).toThrow(/does not specify an exact administration time/);
      else if (second !== 30) expect(due().some(dose => dose.administration.amounts?.[0]?.quantity?.value === 3)).toBe(false);
    }
  }
});
