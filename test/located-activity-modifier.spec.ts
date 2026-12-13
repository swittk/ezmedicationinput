import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it("keeps the application clock with its Site and Activity after a separate rinse", () => {
  const parsed = parseSig("Rinse the mouth before use and apply to skin after use at 8 pm.", { locale: "en" });
  expect(parsed.warnings).toEqual([]);
  const from = "2026-01-02T00:00:00Z";
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(value));
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].target?.text).toBe("skin");
    expect(members[0].schedule?.recurrence).toMatchObject({
      clocks: ["20:00:00"], activityTiming: [{ relation: "after", activity: { text: "use" } }]
    });
    expect(members[0].syntax?.instructionGraph?.actions[0].sourceText).toBe("Rinse the mouth before use");
    expect(nextDueDoses(input, { orderedAt: from, from, timeZone: "UTC", limit: 1 }))
      .toEqual(["2026-01-02T20:00:00+00:00"]);
  }
});

it.each(["", "."])("keeps the procedure's own Action as its Event before the application %j", end => {
  const result = parseSig("Rinse the mouth after eating and apply to the scalp before use" + end, { locale: "en" });
  expect(result.warnings).toEqual([]);
  for (const value of [result.meta.canonical.course, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir)]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const application = stages[0].administrations[0];
    expect(application.target?.text).toBe("scalp");
    expect(application.schedule?.recurrence?.activityTiming).toMatchObject([
      { relation: "before", activity: { text: "use" } }
    ]);
    expect(application.syntax?.instructionGraph?.actions).toMatchObject([
      { sourceText: "Rinse the mouth after eating" }
    ]);
  }
});
