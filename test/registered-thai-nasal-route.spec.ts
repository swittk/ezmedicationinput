import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

it.each(["ทางจมูก", "ทาง จมูก"])("retains the explicitly written Thai nasal route %s on a generic Give", route => {
  let parsed = parseSig("ให้ครั้งละ 1 พ่น " + route + " วันละครั้ง.", { locale: "th" });
  const at = "2027-01-04T00:00:00Z";
  const query = { from: at, orderedAt: at, timeZone: "UTC", limit: 2,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  for (const locale of ["en", "th"] as const) {
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [
      parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)
    ].map(item => structuredClone(item))) {
      const [row] = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "46713006" }));
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "spray" });
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(nextDueDoses(wire, query)).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 7, unit: "spray" });
    }
    parsed = parseSig(formatSig(parsed.meta.canonical.course!, "long", {
      locale, realizationMode: "normalized"
    }), { locale });
  }
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.fhir[0].route?.coding).toContainEqual(expect.objectContaining({ code: "46713006" }));
  expect(calculateTotalUnits({ dosage: parsed.fhir, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
    .toMatchObject({ totalUnits: 7, unit: "spray" });
});
