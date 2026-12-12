import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  projectCanonicalCourse, RouteCode, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 14,
  durationUnit: FhirPeriodUnit.Day, limit: 6 };

function detached(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course),
    toFhirR5Dosages(result.fhirNext)].map(view => JSON.parse(JSON.stringify(view)));
}

it.each(["wound", "clinic region"])("binds an uncoded %s to the prepared application through its guarded clock", site => {
  const source = `Pour 2 mL into your palm and apply to the ${site} at 08:30 on Friday, hold on Friday if pulse <55.`;
  const result = parseSig(source, site === "wound" ? { locale: "en" } : { locale: "en", siteCodeMap: {
    [site]: { text: site, treatmentLocus: true, routeHint: RouteCode["Topical route"] }
  } });
  expect(result.warnings).toEqual([]);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const view of detached(result)) {
    const original = JSON.stringify(view);
    const course = importCanonicalCourse(view);
    expect(course.instruction).toBe(source);
    expect(course.stages).toHaveLength(1);
    const doses = course.stages[0].administrations;
    expect(doses).toHaveLength(1);
    const graph = doses[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "apply", "hold"]);
    expect(graph.actions[0].args.find(q => q.role === "destination")?.text).toBe("your palm");
    expect(doses[0].target?.text).toBe(site);
    expect(doses[0].predicate).toMatchObject({
      kind: "not", condition: { kind: "measurement", name: "pulse", operation: "lt", value: 55 }
    });
    expect(projectCanonicalCourse(course).fhir).toHaveLength(1);
    const due = nextDueDosesDetailed(view, query).filter(x => x.time < "2027-01-18");
    expect(due.map(x => x.time)).toEqual(["2027-01-08T08:30:00+00:00", "2027-01-15T08:30:00+00:00"]);
    for (const { administration } of due) {
      expect(administration.method?.text).toBe("Apply");
      expect(administration.target?.text).toBe(site);
      expect(administration.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    }
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 4, unit: "mL" });
    expect(JSON.stringify(view)).toBe(original);
  }
});

it("keeps the prepared amount on the first site and a separate measured application on the second", () => {
  const source = "Pour 2 mL into your palm and apply to the wound on Wednesday. Apply 3 mL to the scalp on Friday.";
  const result = parseSig(source, { locale: "en" });
  expect(result.warnings).toEqual([]);
  for (const view of detached(result)) {
    const course = importCanonicalCourse(view);
    expect(course.instruction).toBe(source);
    expect(projectCanonicalCourse(course).fhir).toHaveLength(2);
    const due = nextDueDosesDetailed(view, query).filter(x => x.time < "2027-01-18");
    expect(due.map(({ time, administration: a }) => [
      time.slice(0, 10), a.target?.text, a.amounts?.[0].quantity?.value
    ])).toEqual([
      ["2027-01-06", "wound", 2], ["2027-01-08", "scalp", 3],
      ["2027-01-13", "wound", 2], ["2027-01-15", "scalp", 3]
    ]);
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 10, unit: "mL" });
  }
});
