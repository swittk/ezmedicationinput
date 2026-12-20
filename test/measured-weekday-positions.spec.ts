import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const week = {
  from: start, orderedAt: start, timeZone: "UTC",
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 16,
  eventClock: { MORN: "08:00", EVE: "18:00" },
  frequencyDefaults: {
    byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
  }
};

function views(source: string) {
  const parsed = parseSig(source, { locale: "en" });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(x => JSON.parse(JSON.stringify(x)) as typeof x);
}

for (const [source, totalUnits, unit, wednesday] of [
  ["Do not use 1 drop in the right eye every morning on Wednesday, take 1 tablet daily.", 7, "tab", ["08:00"]],
  ["Do not use 1 drop in the right eye every morning on Wednesday, use 1 drop in the right eye daily.", 6, "drop", []],
  ["Do not use 1 drop in the right eye every morning on Wednesday, use 1 drop in the right eye every morning.", 6, "drop", []],
  ["Do not use 1 drop in the right eye every morning on Wednesday, use 1 drop in the right eye every evening.", 7, "drop", ["18:00"]],
  ["Do not take 2 tablets every evening on Wednesday, take 2 tablets twice daily at 08:00 and 18:00.", 26, "tab", ["08:00"]],
  ["Do not take 1 tablet every morning on Wednesday, take 1 tablet twice daily at 08:00 and 20:00.", 13, "tab", ["20:00"]],
  ["Do not take 1 tablet every morning on Wednesday, take 2 tablets every morning.", 14, "tab", ["08:00"]],
  ["Do not use 1 drop in the right eye every morning on Wednesday, use 1 drop in the left eye every morning.", 7, "drop", ["08:00"]],
  ["Do not use 1 drop in the right eye every morning on Wednesday, use 1 drop in each eye daily.", 13, "drop", ["08:00"]],
  ["Take 1 tablet twice daily, do not take 1 tablet every morning on Wednesday.", 13, "tab", ["20:00"]],
] as const) {
  it("binds the measured weekday restriction to its own position in " + source, () => {
    for (const dosage of views(source)) {
      expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits, unit });
      expect(nextDueDoses(dosage, week).filter(at => at.startsWith("2027-01-06T"))
        .map(at => at.slice(11, 16))).toEqual(wednesday);
      if (source.startsWith("Do not use")) {
        const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("Do not use 1 drop in the right eye every morning on Wednesday");
        expect(th).toMatch(/ห้ามใช้.*ตาขวา.*ทุกเช้า.*วันพุธ/);
      }
    }
  });
}

it("requires one clinic position for a measured morning exclusion", () => {
  for (const dosage of views("Do not take 1 tablet every morning on Wednesday, take 1 tablet twice daily.")) {
    const frequencyDefaults = { byCode: { BID: ["06:00", "08:30"] }, byFrequency: { "freq:2/d": ["06:00", "08:30"] } };
    const ambiguous = { ...week, frequencyDefaults };
    for (const read of [() => calculateTotalUnits({ ...ambiguous, dosage }), () => nextDueDoses(dosage, ambiguous)])
      expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
});
