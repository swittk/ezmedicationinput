import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

const oral = "รับประทาน 1 เม็ด", both = "หยอดตาทั้งสองข้าง ข้างละ 2 หยด", need = "เมื่อมีอาการปวด";
const initial = "2027-01-04T00:00:00Z";
const q = { from: initial, orderedAt: initial, timeZone: "UTC", limit: 2, durationValue: 7,
  durationUnit: FhirPeriodUnit.Day, frequencyDefaults: { byCode: { QD: ["07:45"] }, byFrequency: { "freq:1/d": ["07:45"] } } };

it.each([
  [oral + " " + need + " " + both + " วันละครั้ง", false, "07:45"],
  [oral + " " + need + " " + both + " เวลา 08:00 น.", false, "08:00"],
  [oral + " เวลา 20:00 น. " + both + " เวลา 08:00 น. " + need, true, "08:00"]
] as const)("regenerates exactly the two originally measured recipients and their own indication: %s", (source, late, slot) => {
  const original = parseSig(source, { locale: "th" });
  for (const locale of ["en", "th"] as const) {
    const label = formatSig(original.fhirNext, "long", { locale, realizationMode: "normalized" });
    const parsed = parseSig(label, { locale });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const v of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const out = JSON.parse(JSON.stringify(v));
      const stages = importCanonicalCourse(out).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations.map(a => [a.amounts?.[0]?.quantity?.value, a.amounts?.[0]?.quantity?.unit,
        a.target?.text, a.targetCount, a.doseAllocation, !!a.asNeeded, !!a.choice])).toEqual([
        [1, "tab", undefined, undefined, undefined, !late, false],
        [2, "drop", "both eyes", 2, "per-target", late, false]
      ]);
      expect(nextDueDosesDetailed(out, q).map(d => [d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.unit]))
        .toEqual(late ? [[slot, "drop"], ["20:00", "tab"]] : [[slot, "drop"], [slot, "drop"]]);
      expect(() => calculateTotalUnits({ dosage: out, ...q })).toThrow(expect.objectContaining({
        code: late ? "incompatible-dose-units" : "timing-required"
      }));
    }
  }
});

it("does not manufacture a measured eye dose from either a bare target or a signed second action", () => {
  for (const source of [oral + " " + need + " หยอดตาทั้งสองข้าง วันละครั้ง",
    oral + " " + need + " ห้าม" + both + " เวลา 08:00 น."]) {
    const parsed = parseSig(source, { locale: "th" });
    for (const v of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const out = JSON.parse(JSON.stringify(v));
      expect(nextDueDosesDetailed(out, q).filter(d => d.administration.amounts?.[0]?.quantity?.unit === "drop"))
        .toHaveLength(0);
    }
  }
});
