import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

it.each([
  "Remove old patch then apply new patch to clean dry hairless skin twice weekly then rotate sites",
  "Remove old patch. Apply new patch to clean dry hairless skin twice weekly. Rotate sites."
])("keeps removal and rotation separate from the authored weekly application: %s", source => {
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const fresh = JSON.parse(JSON.stringify(form)), course = importCanonicalCourse(fresh);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const [application] = members;
    expect(application.amounts ?? []).toEqual([]);
    expect(application.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "wk" });
    expect(projectCanonicalCourse(course).fhir[0].route?.text).toBe("transdermal");
    const graph = application.syntax?.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["remove", "apply", "rotate"]);
    expect(graph.actions.map(a => a.args.map(b => [b.role, b.text]))).toEqual([
      [["object", "old patch"]], [["object", "new patch"], ["site", "clean dry hairless skin"]], [["object", "sites"]]
    ]);
    expect(graph.relations?.map(r => [r.kind, r.fromActionIndex, r.toActionIndex]))
      .toEqual([["then", 0, 1], ["then", 1, 2]]);
    expect(nextDueDoses(fresh, query)).toEqual(["2027-01-04T00:00:00+00:00", "2027-01-07T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: fresh, ...query, durationValue: 7, durationUnit: "d" }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});
