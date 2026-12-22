import { expect, it } from "vitest";
import {
  calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const period = {
  from, orderedAt: from, timeZone: "UTC", durationValue: 2, durationUnit: "d" as const,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
};

it.each([
  ["Take 1 tablet daily; wait for 1 minute before drinking", "en", "before", "drinking", 1],
  ["กินยา 1 เม็ด วันละครั้ง; รอ 2 นาที ก่อนดื่ม", "th", "before", "ดื่ม", 2]
] as const)("keeps the elapsed direction on its marked procedure in %s",
  (source, locale, relation, activity, minutes) => {
    const result = parseSig(source, { locale });
    expect(result.meta.leftoverText).toBeFalsy();
    const views = [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
    for (const view of views) {
      const dosage = structuredClone(view);
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const wait = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).find(action => action.predicate.lemma === "wait");
      expect(wait?.args).toEqual([
        expect.objectContaining({ role: "duration", quantity: { value: minutes, unit: "min" } }),
        expect.objectContaining({ role: "activity", relation, text: activity })
      ]);
      expect(nextDueDosesDetailed(dosage, { ...period, limit: 2 }).map(due =>
        [due.time, due.administration.amounts?.[0].quantity?.value])).toEqual([
        ["2027-01-04T08:00:00+00:00", 1], ["2027-01-05T08:00:00+00:00", 1]
      ]);
      expect(calculateTotalUnits({ ...period, dosage })).toMatchObject({
        totalUnits: 2, unit: "tab", quantityKind: "scheduled"
      });
    }
  });
