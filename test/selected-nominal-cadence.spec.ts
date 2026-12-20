import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const inspect = { code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
  realizer: "object-duration" as const, argumentParser: "object-duration" as const };
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
  durationValue: 4, durationUnit: FhirPeriodUnit.Day, limit: 12 };

it.each([
  ["Check blood pressure once", "blood pressure", "once", 0],
  ["Observe for dizziness once", "dizziness", "once", 0],
  ["Inspect temperature twice", "temperature", "twice", 0],
  ["Inspect temperature every 6 hours and take 1 tablet daily", "temperature", "every 6 hours", 4],
  ["Check blood pressure once and take 1 tablet twice daily", "blood pressure", "once", 8],
  ["Take 1 tablet twice daily and check blood pressure once", "blood pressure", "once", 8],
] as const)("preserves the actual noun distinct from its procedure cadence: %s", (text, name, time, count) => {
  const parsed = parseSig(text, { instructionActionMap: { inspect } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    const frame = row.syntax?.instructionGraph?.actions.find(action => action.predicate.semanticClass === "observe");
    expect(frame?.args).toMatchObject([{ role: "object", text: name }, { role: "time", text: time }]);
    const inFourDays = nextDueDoses(input, query).filter(time => Date.parse(time) < Date.parse("2027-01-05T00:00:00Z"));
    expect(inFourDays).toHaveLength(count);
    if (count) expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(count);
  }
});

it("does not split a provider's whole noun at a terminal count", () => {
  const parsed = parseSig("Check station once", { instructionConceptMap: {
    "station once": { code: "station-once", role: AdviceArgumentRole.Object, display: "station once" }
  } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
    const frame = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.actions[0];
    expect(frame?.args).toMatchObject([{ role: "object", conceptId: "station-once", text: "station once" }]);
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it("keeps the initial immediate tablet and the observation's interval before the activity", () => {
  const parsed = parseSig("Take 1 tablet now, check blood pressure every 6 hours before exercise");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const frames = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    const observation = frames.find(f => f.predicate.semanticClass === "observe");
    expect(observation?.args.map(a => [a.role, a.text])).toEqual([["object", "blood pressure"], ["time", "every 6 hours"], ["activity", "exercise"]]);
    expect(observation?.args[2].relation).toBe("before");
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(1);
  }
});

it("publishes the selected provider reading, not a missing dose for a head that can accept one", () => {
  const provider = { instructionActionMap: { inspect: { ...inspect, acceptsAmount: true, definesDose: true } } };
  const parsed = parseSig("Take 1 tablet now, inspect glucose daily", provider);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const action = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).find(f => f.predicate.lemma === "inspect");
    expect(action?.args).toMatchObject([{ role: "object", text: "glucose" }, { role: "time", text: "daily" }]);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(1);
  }
});
