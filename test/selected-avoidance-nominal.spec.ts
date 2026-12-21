import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [parsed.meta.canonical.course!, wire(parsed.fhir), wire(parsed.fhirNext),
    wire(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 3,
  durationValue: 3, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Avoid eyes and use 1 g to the cheek daily at 09:00.", "60819002"],
  ["หลีกเลี่ยงตา และใช้ 1 กรัม เวลา 9:00 ทุกวัน", undefined]
])("the avoided site does not become the site of an independent scheduled dose: %s", (source, useSite) => {
  for (const input of views(source!)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.target?.coding?.[0]?.code).toBe(useSite);
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
    expect(row.syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
      predicate: expect.objectContaining({ lemma: "avoid" }),
      args: [expect.objectContaining({ role: "site", coding: expect.objectContaining({ code: "81745001" }) })]
    }));
    expect(nextDueDosesDetailed(input, query).map(item => item.time))
      .toEqual(["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00", "2027-01-06T09:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 3, unit: "g" });
  }
});

it.each(["Avoid eyes and wash hands", "หลีกเลี่ยงตา และล้างมือ"])(
  "each action owns its original site without inheriting another's force: %s", source => {
    for (const input of views(source)) {
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.length ?? 0).toBe(0);
      expect(rows[0].syntax?.instructionGraph?.actions?.map(a => [a.predicate.lemma, a.force, a.args[0].coding?.code]))
        .toEqual([["avoid", "warning", "81745001"], ["wash", "sequence", "85562004"]]);
    }
  });

it.each(["Avoid eyes and lips", "Avoid alcohol and drinking 10 mL of water."])(
  "a coordinated nominal is not a second procedure or dose: %s", source => {
    for (const input of views(source)) {
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.length ?? 0).toBe(0);
      expect(rows[0].syntax?.instructionGraph?.actions?.map(a => a.predicate.lemma)).toEqual(["avoid"]);
    }
  });
