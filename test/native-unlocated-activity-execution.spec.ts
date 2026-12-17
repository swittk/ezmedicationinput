import { expect, it } from "vitest";
import { nextDueDosesDetailed, parseSig, projectCanonicalCourse } from "../src";

it.each(["before", "after"] as const)(
  "does not use a facility round to invent the timing of an unobserved activity: %s",
  relation => {
    const course = parseSig("Take 1 tablet at 08:00; take 2 tablets daily").meta.canonical.course!;
    const [selected, relative] = course.stages.flatMap(stage => stage.administrations);
    expect(selected.amounts?.[0]?.quantity?.value).toBe(1);
    expect(relative.amounts?.[0]?.quantity?.value).toBe(2);
    relative.schedule!.recurrence!.activityTiming = [{ relation, activity: { text: "Exercise" } }];
    const { fhir, fhirNext } = projectCanonicalCourse(course);
    const from = "2027-01-01T00:00:00Z";
    for (const wire of [course, fhir, fhirNext]) {
      const due = nextDueDosesDetailed(JSON.parse(JSON.stringify(wire)), { from, orderedAt: from,
        timeZone: "UTC", limit: 2, frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } });
      expect(due.map(d => [d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["08:00", 1], ["08:00", 1]]);
    }
  }
);
