import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const inspect: ParseOptions = { instructionActionMap: { inspect: {
  code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
  realizer: "object-duration", argumentParser: "object-duration"
} } };
const from = "2027-01-04T00:00:00Z", query = { from, orderedAt: from, timeZone: "UTC", limit: 3 };

it.each([
  ["Check blood pressure every week on Mondays at 08:00, take 2 tablets as needed", undefined, "blood pressure", "every week", "Mondays", "08:00", true],
  ["Inspect temperature weekly on Fridays at 10:00, take 2 capsules as needed", inspect, "temperature", "weekly", "Fridays", "10:00", true],
  ["Monitor glucose once weekly on Thursdays at 09:00, take 2 tablets twice daily", undefined, "glucose", "once weekly", "Thursdays", "09:00", false]
] as const)("keeps the whole procedure calendar local across an independently coordinating delimiter: %s",
  (text, options, target, interval, day, clock, prn) => {
    const p = parseSig(text, options);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const course = importCanonicalCourse(structuredClone(wire)), rows = course.stages.flatMap(s => s.administrations);
      const drugs = rows.filter(r => r.amounts?.length);
      expect(drugs).toHaveLength(1);
      expect(drugs[0].amounts![0].quantity?.value).toBe(2);
      expect(rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? [])).toContainEqual(expect.objectContaining({
        args: expect.arrayContaining([
          expect.objectContaining({ role: "object", text: target }), expect.objectContaining({ role: "time", text: interval }),
          expect.objectContaining({ role: "time", text: day }), expect.objectContaining({ role: "time", text: clock })
        ])
      }));
      if (prn) {
        expect(drugs[0].asNeeded).toBe(true);
        expect(nextDueDoses(course, query)).toEqual([]);
      } else {
        expect(drugs[0].schedule?.recurrence?.frequency).toBe(2);
        expect(nextDueDoses(course, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
      }
    }
});

it.each([
  ["Take 2 tablets as needed, check blood pressure daily on Mondays at 08:00", undefined, "blood pressure", "daily", "Mondays", "08:00", true],
  ["Take 2 capsules daily, inspect temperature weekly on Fridays at 10:00", inspect, "temperature", "weekly", "Fridays", "10:00", false],
  ["กิน 2 เม็ดทุกวัน, check blood pressure weekly on Mondays at 08:00", undefined, "blood pressure", "weekly", "Mondays", "08:00", false],
] as const)("does not donate the trailing procedure's selected calendar to the earlier drug: %s",
  (text, options, object, cadence, day, clock, prn) => {
    const p = parseSig(text, options);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const course = importCanonicalCourse(structuredClone(wire));
      const rows = course.stages.flatMap(s => s.administrations), drugs = rows.filter(row => row.amounts?.length);
      expect(drugs).toHaveLength(1);
      expect(drugs[0].amounts![0].quantity?.value).toBe(2);
      expect(drugs[0].schedule?.recurrence?.dayOfWeek).toBeUndefined();
      expect(drugs[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? [])).toContainEqual(expect.objectContaining({
        args: expect.arrayContaining([expect.objectContaining({ role: "object", text: object }),
          ...[cadence, day, clock].map(text => expect.objectContaining({ role: "time", text }))])
      }));
      if (prn) expect(drugs[0].asNeeded).toBe(true);
      else expect(drugs[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(nextDueDoses(course, query)).toEqual(prn ? [] :
        ["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00", "2027-01-06T09:00:00+00:00"]);
    }
  });
