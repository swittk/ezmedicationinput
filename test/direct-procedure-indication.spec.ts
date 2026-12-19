import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, getMedicationInstructionAction, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 28,
  eventClock: { MORN: "08:00", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))];
}

it("keeps the wound indication on the procedure across the two positions of a measured calendar", () => {
  for (const v of views("Clean the wound as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.")) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    const doses = rows.filter(row => row.amounts?.length);
    expect(doses).toHaveLength(2);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.filter(a => a.predicate.lemma === "clean")).toMatchObject([{ args: [
      { role: "site", text: "the wound", conceptId: "wound" }, { role: "manner", text: "as needed" }
    ] }]);
    expect(rows.some(row => row.asNeeded)).toBe(false);
    expect(doses.map(row => row.excludedWeekdays)).toEqual([["tue"], undefined]);
    const due = nextDueDosesDetailed(v, query).filter(d => d.time < "2027-01-11");
    expect(due.map(d => d.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: 6, unit: "cap", quantityKind: "scheduled"
    });
  }
});

it.each([
  ["as needed for pain", "daily", 7],
  ["PRN", "every 8 hours", 21]
] as const)("keeps %s on the selected direct Site before an independent tablet regimen", (manner, schedule, count) => {
  for (const v of views(`Clean the wound ${manner}. Take 1 tablet ${schedule}.`)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    const doses = rows.filter(row => row.amounts?.length);
    expect(doses).toMatchObject([{ amounts: [{ quantity: { value: 1, unit: "tab" } }] }]);
    expect(doses[0].asNeeded).toBeFalsy();
    expect(doses[0].target).toBeUndefined();
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.filter(a => a.predicate.lemma === "clean")).toMatchObject([{ args: [
      { role: "site", text: "the wound" }, { role: "manner", text: manner, asNeeded: true }
    ] }]);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: count, unit: "tab", quantityKind: "scheduled"
    });
  }
});

it("retains a separately authored reason on the medication", () => {
  const p = parseSig("Clean the wound as needed. Take 1 tablet daily as needed for pain.", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhir.filter(d => d.doseAndRate?.length)).toMatchObject([{ asNeeded: true, asNeededFor: [{ text: "pain" }] }]);
  for (const v of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(v))).stages.flatMap(s => s.administrations);
    const doses = rows.filter(row => row.amounts?.length);
    expect(doses).toMatchObject([{ asNeeded: true, syntax: { prn: { reason: { coding: { code: "22253000" } } } } }]);
    expect(doses[0].target).toBeUndefined();
  }
});

it("attaches a direct Site and its indication once before the measured positions", () => {
  const source = "Wash your hands as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  for (const v of views(source)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows.filter(r => r.amounts?.length)).toHaveLength(2);
    const steps = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.predicate.lemma === "wash");
    expect(steps).toMatchObject([{ sourceText: "Wash your hands as needed", args: [
      { role: "site", text: "your hands", conceptId: "hands" }, { role: "manner", text: "as needed" }
    ] }]);
    expect(rows.every(row => !row.asNeeded && !row.syntax?.site)).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({ totalUnits: 6, unit: "cap" });
  }
});

it("keeps a shampoo indication separate from a later measured pain indication", () => {
  for (const v of views("Shampoo the scalp as needed. Take 2 tablets every 8 hours as needed for pain.")) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    const doses = rows.filter(row => row.amounts?.length);
    expect(doses).toHaveLength(1);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toMatchObject([{ predicate: { lemma: "shampoo" }, args: [
      { role: "site", text: "the scalp", conceptId: "scalp" }, { role: "manner", text: "as needed" }
    ] }]);
    expect(doses[0].target).toBeUndefined();
    expect(doses[0].asNeeded).toBe(true);
    expect(doses[0].syntax?.prn?.reason?.coding?.code).toBe("22253000");
    expect(doses[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({ totalUnits: 42, quantityKind: "maximum", unit: "tab" });
  }
});

it.each([false, true])("respects an external procedure's declared dose valence (%s)", definesDose => {
  const base = getMedicationInstructionAction("clean")!;
  const debrist = { ...base, code: "debrist", display: "Debrist", aliases: ["debrist"], definesDose };
  const p = parseSig("Debrist the wound PRN. Take 1 tablet every 8 hours.", { instructionActionMap: { debrist } });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const original of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(original));
    const [procedure, medication] = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(procedure.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "debrist" },
      args: [{ role: "site", conceptId: "wound" }, { role: "manner", asNeeded: true }] }]);
    expect(medication.amounts?.[0]?.quantity?.value).toBe(1);
    const total = () => calculateTotalUnits({ ...query, dosage });
    if (definesDose) expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(total()).toMatchObject({ totalUnits: 21, quantityKind: "scheduled", unit: "tab" });
  }
});
