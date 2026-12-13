import { expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";
import { FhirPeriodUnit } from "../src/types";

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  limit: 16, durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", EVE: "18:00" }
};

it.each([
  { text: "Take 1 capsule every morning and evening, hold the morning dose on Fridays.", skip: "08T08:00", units: 13, target: "morning" },
  { text: "Take 1 capsule every morning and evening, hold the evening dose on Mondays.", skip: "04T18:00", units: 13, target: "evening" },
  { text: "Take 2 tablets in the morning and evening; hold the evening dose on Wednesday.", skip: "06T18:00", units: 26, target: "evening" }
])("applies a weekday exclusion only at the selected position in $text", ({ text, skip, units, target }) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const expected: string[] = [];
  for (let day = 4; day <= 10; day++) for (const hour of ["08", "18"]) {
    const point = (day < 10 ? "0" : "") + day + "T" + hour + ":00";
    if (point !== skip) expected.push(point);
  }
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(view)) as typeof view;
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"]]);
    const due = nextDueDosesDetailed(dosage, week).filter(r => r.time < "2027-01-11").map(r => r.time.slice(8, 16));
    expect(due).toEqual(expected);
    expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(units);
    const wording = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(wording.match(/hold the \w+ dose/gi)?.map(x => x.toLowerCase())).toEqual(["hold the " + target + " dose"]);
  }
});
