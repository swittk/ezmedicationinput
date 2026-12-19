import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 1,
  durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", EVE: "18:00", NIGHT: "21:00" } };

it.each([
  ["Hold the morning dose if dizzy", "right eye", "1290032005"],
  ["Hold the right eye dose if eye pain", "right eye", "1290032005"],
  ["Hold the right eye dose if eye pain", "study ear", "ear-a"]
])("does not move the condition in %s onto a separate evening dose (%s)", (instruction, target, code) => {
  const r = parseSig(instruction + " and use 2 drops in the " + target + " every evening.", {
    siteCodeMap: { "study ear": { text: "study ear", coding: { code: "ear-a" } } }
  });
  for (const wire of [r.meta.canonical.course, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)]) {
    const saved = JSON.parse(JSON.stringify(wire)), rows = importCanonicalCourse(saved).stages.flatMap(s => s.administrations);
    const evening = rows.filter(x => x.amounts?.[0]?.quantity?.unit === "drop");
    expect(evening).toHaveLength(1);
    expect(evening[0]).toMatchObject({ amounts: [{ quantity: { value: 2 } }], target: { coding: [{ code }] },
      schedule: { recurrence: { anchors: ["EVE"] } } });
    expect(evening[0].predicate).toBeUndefined();
    expect(evening[0].asNeeded).toBeUndefined();
    for (const enabled of [false, true]) expect(calculateTotalUnits({
      ...query, dosage: saved, evaluateCondition: () => enabled
    }).totalUnits).toBe(2);
  }
  // A later grammar may structure the Hold. Until then its condition cannot silently disappear.
  if (r.meta.leftoverText) expect(r.meta.leftoverText).toContain(instruction);
});

it("allows genuine internal time coordination under one measurement condition", () => {
  const r = parseSig("If SBP < 90, take 1 tablet every morning and at night.");
  for (const wire of [r.meta.canonical.course, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)]) {
    const saved = JSON.parse(JSON.stringify(wire)), rows = importCanonicalCourse(saved).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ predicate: { name: "sbp", operation: "lt", value: 90 },
      amounts: [{ quantity: { value: 1 } }], schedule: { recurrence: { anchors: ["MORN", "NIGHT"] } } });
    for (const on of [false, true]) expect(calculateTotalUnits({
      ...query, dosage: saved, evaluateCondition: () => on
    }).totalUnits).toBe(on ? 2 : 0);
  }
});
