import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  projectCanonicalCourse, toFhirR5Dosages } from "../src";

it.each([
  "shake bottle",
  "rinse with clean water",
  "rinse with clean water before shake bottle"
].map(activity => ["Clean external intimate area before " + activity + " then take 1 tablet daily", activity] as const))(
"keeps the procedure's selected Site local in every complete reading of %s", (source, activity) => {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeUndefined();
  const q = { orderedAt: "2027-01-04", from: "2027-01-04", timeZone: "UTC", limit: 3,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    const clean = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.predicate.lemma === "clean");
    expect(clean).toHaveLength(1);
    const args = clean[0].args;
    for (const [role, text] of [["site", "external intimate area"], ["activity", activity]] as const) {
      const matching = args.filter(arg => arg.role === role);
      expect(matching).toHaveLength(1);
      const arg = matching[0];
      expect(arg.span && source.slice(arg.span.start, arg.span.end)).toBe(text);
      if (role === "activity") expect(arg.relation).toBe("before");
    }
    const medications = rows.filter(row => row.amounts?.length);
    expect(medications).toHaveLength(1);
    expect(medications[0].target).toBeUndefined();
    expect(projectCanonicalCourse(course).fhir.filter(row => row.doseAndRate?.length).every(row => !row.site)).toBe(true);
    expect(medications[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    const visits = nextDueDosesDetailed(input, q);
    expect(visits.map(visit => visit.time)).toEqual(["04", "05", "06"].map(day => "2027-01-" + day + "T08:00:00+00:00"));
    expect(visits.every(visit => visit.administration.amounts?.[0]?.quantity?.value === 1)).toBe(true);
    expect(calculateTotalUnits({ dosage: input, ...q, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});
