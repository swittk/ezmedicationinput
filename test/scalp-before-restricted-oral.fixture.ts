import { expect } from "vitest";
import {
  calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed
} from "../src";
import type { parseSig } from "../src";

type PublicDosageView = NonNullable<ReturnType<typeof parseSig>["meta"]["canonical"]["course"]> |
  ReturnType<typeof parseSig>["fhir"] | ReturnType<typeof parseSig>["fhirNext"];

export function expectLocalScalpProcedureAndOralHold(view: PublicDosageView,
  held: typeof EventTiming.Morning | typeof EventTiming["Before Sleep"], siteCode: string) {
  const wire = JSON.parse(JSON.stringify(view)) as typeof view;
  const administrations = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
  const actions = administrations.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
  const rubs = actions.filter(a => a.predicate.lemma === "rub");
  expect(rubs).toHaveLength(1);
  expect(rubs[0].args).toEqual(expect.arrayContaining([
    expect.objectContaining({ role: "site", normalized: "scalp", coding: expect.objectContaining({ code: siteCode }) }),
    expect.objectContaining({ role: "time", text: "twice daily", coding: expect.objectContaining({ code: "BID" }) }),
    expect.objectContaining({ role: "manner", text: "as needed", asNeeded: true })
  ]));
  expect(rubs[0].args.filter(a => a.role === "time")).toHaveLength(1);
  expect(rubs[0].args.some(a => a.quantity)).toBe(false);
  const oral = administrations.filter(r => r.amounts?.length);
  expect(oral.flatMap(r => r.schedule?.recurrence?.anchors ?? []).sort()).toEqual(["EVE", "HS", "MORN", "NOON"]);
  for (const dose of oral) {
    expect(dose.amounts?.map(x => x.quantity)).toEqual([expect.objectContaining({ value: 1, unit: "tab" })]);
    expect(dose.asNeeded).toBeFalsy();
    expect(dose.schedule?.recurrence?.frequency).toBeUndefined();
    expect(dose.target).toBeUndefined();
    expect(dose.route?.coding?.[0]?.code).toBe("26643006");
    const selected = dose.schedule?.recurrence?.anchors?.includes(held);
    expect(dose.schedule?.recurrence?.dayOfWeek).toEqual(selected ? ["thu"] : ["tue", "thu"]);
    expect(dose.excludedWeekdays ?? []).toEqual(selected ? ["tue"] : []);
  }
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 16,
    durationValue: 4, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", NOON: "12:00", EVE: "18:00", HS: "22:00" },
    frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
  };
  const tuesday = held === EventTiming.Morning ? ["12:00", "18:00", "22:00"] : ["08:00", "12:00", "18:00"];
  const due = [...tuesday.map(h => ["2027-01-05T" + h, 1]),
    ...["08:00", "12:00", "18:00", "22:00"].map(h => ["2027-01-07T" + h, 1])];
  expect(nextDueDosesDetailed(wire, query).filter(d => d.time < "2027-01-08").map(d =>
    [d.time.slice(0, 16), d.administration.amounts?.[0]?.quantity?.value])).toEqual(due);
  expect(calculateTotalUnits({ ...query, dosage: wire }).totalUnits).toBe(7);
}
