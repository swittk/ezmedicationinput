import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6 };
const sites = {
  moob: { coding: { system: "urn:clinical-test:site", code: "M" }, text: "Moob" },
  goob: { coding: { system: "urn:clinical-test:site", code: "G" }, text: "Goob" },
  loop: { coding: { system: "urn:clinical-test:site", code: "L" }, text: "Loop" }
};

it.each([
  ["apply to moob and goob 1 g at 08:00", "en", ["M", "G"], ["08:00"], "g"],
  ["apply to moob and goob and loop 1 g at 08:00", "en", ["M", "G", "L"], ["08:00"], "g"],
  ["apply to moob and goob 1 g at 08:00; apply to moob and goob 1 g at 20:00", "en", ["M", "G"], ["08:00", "20:00"], "g"],
  ["หยอดตาขวาและตาซ้าย ครั้งละ 1 หยด เวลา 08:00", "th", ["1290032005", "1290031003"], ["08:00"], "drop"],
  ["หยอดตาขวาและตาซ้าย ครั้งละ 1 หยด เวลา 08:00 และ หยอดตาขวาและตาซ้าย ครั้งละ 1 หยด เวลา 20:00",
    "th", ["1290032005", "1290031003"], ["08:00", "20:00"], "drop"]
] as const)("owns the measured amount and exact clock after the complete Site nominal in %s",
  (source, locale, codes, clocks, unit) => {
    const result = parseSig(source, { locale, siteCodeMap: sites });
    expect(result.meta.leftoverText).toBeFalsy();
    const expected: Array<[string, string, number, string]> = [];
    for (const clock of clocks) for (const site of codes) expected.push([clock, site, 1, unit]);
    for (const f of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
      const input = JSON.parse(JSON.stringify(f)) as typeof f;
      const recovered: Array<[string | undefined, string | undefined, number | undefined, string | undefined]> = [];
      for (const stage of importCanonicalCourse(input).stages) for (const a of stage.administrations) {
        const amount = a.amounts?.[0].quantity;
        recovered.push([a.schedule?.recurrence?.clocks?.[0]?.slice(0, 5), a.target?.coding?.[0]?.code, amount?.value, amount?.unit]);
      }
      expect(recovered).toEqual(expected);
      const due = nextDueDosesDetailed(input, { ...query, limit: expected.length });
      expect(due.map(d => [d.time.slice(11, 16), d.administration.target?.coding?.[0]?.code,
        d.administration.amounts?.[0].quantity?.value, d.administration.amounts?.[0].quantity?.unit])).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: expected.length, unit });
    }
  });
