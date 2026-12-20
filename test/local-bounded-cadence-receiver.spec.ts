import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const custom: ParseOptions = { instructionActionMap: { inspect: {
  code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
  argumentParser: "object-duration", realizer: "object-duration"
} } };
const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3 };

it.each([
  ["Observe for dizziness every 6 hours for 3 days, take 2 tablets twice daily", undefined, "dizziness", "every 6 hours", 3, false],
  ["Take 2 capsules as needed, inspect temperature weekly for 2 weeks", custom, "temperature", "weekly", 2, true],
  ["Check blood pressure daily for 3 days, กิน 2 เม็ด เมื่อจำเป็น", undefined, "blood pressure", "daily", 3, true],
] as const)("retains the procedure's complete bounded cadence independently of the dose: %s",
  (source, options, object, time, duration, prn) => {
    const p = parseSig(source, options);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const course = importCanonicalCourse(structuredClone(wire)), rows = course.stages.flatMap(s => s.administrations);
      const actions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
      expect(actions).toContainEqual(expect.objectContaining({ args: expect.arrayContaining([
        expect.objectContaining({ role: "object", text: object }), expect.objectContaining({ role: "time", text: time }),
        expect.objectContaining({ role: "duration", relation: "for", quantity: expect.objectContaining({ value: duration }) }),
      ]) }));
      const drugs = rows.filter(r => r.amounts?.length);
      expect(drugs).toHaveLength(1);
      expect(drugs[0].amounts![0].quantity?.value).toBe(2);
      expect(drugs[0].schedule?.recurrence?.courseLength).toBeUndefined();
      if (prn) {
        expect(drugs[0].asNeeded).toBe(true);
        expect(nextDueDoses(course, query)).toEqual([]);
      } else {
        expect(drugs[0].schedule?.recurrence?.frequency).toBe(2);
        expect(nextDueDoses(course, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
      }
    }
  });
