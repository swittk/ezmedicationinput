import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const en = "Take 1 tablet at 07:30 and 21:30 for 3 days";
const rhs = "2 tablets twice daily at the same times afterwards";
const th = "กิน 1 เม็ด เวลา 07:30 และ 21:30 เป็นเวลา 3 วัน หรือ 2 เม็ด วันละ 2 ครั้ง เวลาเดิม";
const from = "2027-01-01T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", durationUnit: FhirPeriodUnit.Day, durationValue: 5,
  config: { frequencyDefaults: { byCode: { BID: ["09:00", "17:00"], TID: ["07:00", "13:00", "19:00"] } } } };
const custom = en + ", or " + rhs.replace("tablets", "lumets");
function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(w => JSON.parse(JSON.stringify(w)));
}
it.each([
  [en + ", or " + rhs, undefined, "tab", ["09:00","17:00"], 5],
  [en + " or " + rhs + ".", undefined, "tab", ["09:00","17:00"], 5],
  [th, undefined, "tab", ["09:00","17:00"], 5],
  [custom, { unitMap: { lumets: "tab" } }, "tab", ["09:00","17:00"], 5],
  [en + ", or 2 mL twice daily", undefined, "mL", ["09:00","17:00"], 5],
  [en + ", or 2 tablets three times daily at the same times afterwards", undefined, "tab", ["07:00","13:00","19:00"], 5],
  [en + ", or 2 tablets twice daily at 11:00 and 16:00", undefined, "tab", ["11:00","16:00"], 5],
  [en + ", or 2 tablets twice daily at the same times for 2 days", undefined, "tab", ["09:00","17:00"], 2]
] as const)("requires a choice before supplying either independently measured regimen: %s", (source, options, unit, rightClocks, days) => {
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.amounts?.[0]?.quantity?.unit])).toEqual([[1,"tab"],[2,unit]]);
    const first = rows[0].choice!, second = rows[1].choice!;
    expect(first.groupId).toBe(second.groupId);
    expect(first.branchId).not.toBe(second.branchId);
    const required = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(required);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrow(required);
    for (const [index, choice] of [first, second].entries()) {
      const q = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const clocks = index ? rightClocks : ["07:30", "21:30"];
      const due = nextDueDosesDetailed(dosage, { ...q, limit: clocks.length });
      expect(due.map(v => [v.time.slice(11,16), v.administration.amounts?.[0]?.quantity?.value]))
        .toEqual(clocks.map(c => [c, index ? 2 : 1]));
      expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(index ? 2 * days * clocks.length : 6);
      const late = nextDueDosesDetailed(dosage, { ...q, from: "2027-01-05T00:00:00Z", limit: 1 });
      expect(late.map(v => v.time.slice(11,16))).toEqual(index && days === 5 ? [clocks[0]] : []);
    }
  }
});

it("does not turn an unregistered unit into an executable second tablet regimen", () => {
  for (const dosage of views(custom)) {
    for (const stage of importCanonicalCourse(dosage).stages)
      expect(stage.administrations.some(r => r.amounts?.some(a => a.quantity?.value === 2))).toBe(false);
  }
});

it("does not grant a withheld second amount", () => {
  for (const dosage of views(en + ", or withhold " + rhs)) {
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(6);
    expect(nextDueDosesDetailed(dosage, { ...query, from: "2027-01-05T00:00:00Z", limit: 1 })).toEqual([]);
  }
});
