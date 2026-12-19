import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 4,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function check(source: string, unit: string, expected: number, reversed: boolean, bound: boolean) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const v of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))]) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    const doses = rows.filter(row => row.amounts?.length);
    expect(doses).toHaveLength(1);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).filter(a => a.predicate.lemma === "clean");
    expect(actions).toHaveLength(1);
    const [clean] = actions;
    const manner = { role: "manner", text: "as needed" };
    const cadence = { role: "time", normalized: "BID", coding: { code: "BID" } };
    expect(clean?.args).toMatchObject([
      { role: "site", text: "the wound", conceptId: "wound" },
      ...(reversed ? [manner, cadence] : [cadence, manner]),
      ...(bound ? [{ role: "duration", relation: "for", quantity: { value: 5, unit: "d" } }] : [])
    ]);
    expect(doses[0].asNeeded).toBeFalsy();
    expect(doses[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit });
    const due = nextDueDosesDetailed(v, query);
    expect(due).toHaveLength(4);
    expect(due.some(d => d.asNeeded)).toBe(false);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: expected, unit, quantityKind: "scheduled"
    });
  }
}

it("retains the tablet after a separately bounded wound care indication", () => {
  check("Clean the wound twice daily as needed for 5 days. Take 1 tablet daily.", "tab", 7, false, true);
});

it("keeps the bound local when a measured tablet precedes the wound care instruction", () => {
  check("Take 1 tablet daily. Clean the wound twice daily as needed for 5 days.", "tab", 7, false, true);
});

it("keeps an early wound care indication separate from the elapsed capsule course", () => {
  check("Clean the wound as needed twice daily. Take 1 capsule every 8 hours.", "cap", 21, true, false);
});

it("keeps the wound care indication and its following frequency and duration together", () => {
  check("Clean the wound as needed twice daily for 5 days. Take 1 tablet daily.", "tab", 7, true, true);
});
