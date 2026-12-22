import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const prior = "Take 1 tablet at 07:30 and 21:30 for 3 days";
const query = { orderedAt: "2026-12-01T00:00Z", from: "2026-12-04T00:00Z",
  timeZone: "UTC", limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day,
  config: { frequencyDefaults: { byCode: { BID: ["09:00","17:00"], TID: ["07:00","13:00","19:00"] } } } };
function views(input: string) {
  const { meta, fhir, fhirNext } = parseSig(input);
  return [meta.canonical.course!, fhir, fhirNext, toFhirR5Dosages(fhirNext)].map(w => JSON.parse(JSON.stringify(w)));
}
it.each([
  [prior + ", then 2 tablets twice daily at the same times afterwards.", ["07:30","21:30","07:30"], 4],
  [prior + "; then take 2 tablets twice daily at the same times subsequently", ["07:30","21:30","07:30"], 4],
  [prior + ", then 2 tablets three times daily at the same times afterwards.", ["07:00","13:00","19:00"], 6],
  [prior + ", then take 2 tablets at 11:00 and 18:00", ["11:00","18:00","11:00"], 4],
  ["กิน 1 เม็ด เวลา 07:30 และ 21:30 เป็นเวลา 3 วัน จากนั้นกิน 2 เม็ด วันละ 2 ครั้ง เวลาเดิม", ["07:30","21:30","07:30"], 4],
] as const)("retains only the applicable clock positions: %s", (input, clocks, total) => {
  for (const dosage of views(input)) {
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => d.time.slice(11,16))).toEqual(clocks);
    expect(due.map(d => d.administration.amounts?.[0]?.quantity?.value)).toEqual([2,2,2]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(total);
  }
});
it("does not turn a signed continuation into a new dose", () => {
  for (const dosage of views(prior + ", then withhold 2 tablets twice daily at the same times afterwards.")) {
    expect(nextDueDosesDetailed(dosage,query)).toEqual([]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(0);
  }
});
it("does not resolve an explicit choice of first-phase clocks on behalf of the patient", () => {
  for (const dosage of views(prior.replace("and 21:30","or 21:30")+", then 2 tablets twice daily at the same times afterwards.")) {
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});
