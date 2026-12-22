import { expect, it } from "vitest";
import {
  FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 8,
  durationValue: 4, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
};

it("keeps each shared signed nominal Time on its own warning and off both measured schedules", () => {
  const parsed = parseSig("Take 1 tablet daily; do not eat or drink before bedtime. " +
    "Take 2 tablets daily; should not eat or drink with meals.");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows.map(a => a.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
    for (const [index, relation, normalized, modality] of [[0, "before", "HS", undefined], [1, "with", "C", "should"]] as const) {
      const row = rows[index];
      const actions = row.syntax!.instructionGraph!.actions;
      expect(actions.map(action => [action.predicate.lemma, action.polarity, action.modality]))
        .toEqual([["eat-food", "negate", modality], ["drink", "negate", modality]]);
      for (const action of actions)
        expect(action.args).toMatchObject([{ role: "time", relation, normalized }]);
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(row.schedule?.recurrence?.anchors).toBeUndefined();
    }
    expect(nextDueDoses(input, query).map(time => time.slice(11, 16))).toEqual(Array(8).fill("08:00"));
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 12, unit: "tab" });
  }
});
