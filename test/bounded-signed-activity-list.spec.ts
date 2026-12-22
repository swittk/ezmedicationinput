import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };

it.each([
  ["must not eat, drink, or lie down within 45 minutes after taking.", [45, 45, 45], ["after", "after", "after"], "must"],
  ["do not eat within 20 minutes before taking, drink, or lie down within 30 minutes after taking",
    [20, 30, 30], ["before", "after", "after"], undefined],
] as const)("preserves the actual authored bounds without changing the standing Schedule: %s", (tail, duration, activity, modality) => {
  const source = "Take 1 tablet daily; " + tail;
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = structuredClone(input);
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const warnings = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(warnings.map(action => [action.predicate.lemma, action.polarity, action.modality])).toEqual([
      ["eat-food", "negate", modality], ["drink", "negate", modality], ["lie-down", "negate", modality]
    ]);
    expect(warnings.map(action => {
      const measure = action.args.find(arg => arg.role === "duration");
      return [measure?.relation, measure?.quantity?.value, measure?.quantity?.unit,
        action.args.find(arg => arg.role === "activity")?.relation];
    })).toEqual(duration.map((value, index) => ["within", value, "min", activity[index]]));
    expect(nextDueDosesDetailed(dosage, query).map(result => [result.time.slice(11,16), result.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["08:00", 1], ["08:00", 1]]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});

it("does not move the procedural conjunction's shared duration onto the standing tablet", () => {
  const source = "Take 1 tablet daily; cannot eat and drink for 45 minutes.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = structuredClone(input);
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const authored = rows[0]?.syntax?.instructionGraph;
    expect(authored?.actions.map(action => [action.predicate.lemma, action.polarity, action.modality]))
      .toEqual([["eat-food", "negate", "can"], ["drink", "negate", "can"]]);
    for (const action of authored?.actions ?? []) expect(action.args).toContainEqual(expect.objectContaining({
      role: "duration", relation: "for", quantity: { value: 45, unit: "min" }
    }));
    expect(authored?.connectorSpans).toContainEqual(expect.objectContaining({ text: "and", coordination: "conjunction" }));
    expect(nextDueDosesDetailed(dosage, query).map(result => [result.time.slice(11, 16), result.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["08:00", 1], ["08:00", 1]]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});
