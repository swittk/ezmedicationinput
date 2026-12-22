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

const choice = en + ", or 2 tablets twice daily at the same times";
const daily = "Take 3 tablets at 11:00 daily for 2 days";
const thaiDaily = "กิน 3 เม็ด เวลา 11:00 ทุกวัน เป็นเวลา 2 วัน";
it.each([
  choice + ". " + daily + ".", daily + "; " + choice, choice + "; " + daily,
  daily + ". " + choice + " afterwards.", th + ". " + thaiDaily, thaiDaily + "; " + th
])("keeps a separate timed medicine outside both alternative branches: %s", source => {
  for (const dosage of views(source)) {
    const course = importCanonicalCourse(dosage);
    const members = course.stages.reduce((rs, stage) => rs.concat(stage.administrations),
      [] as typeof course.stages[0]["administrations"]);
    const outside = members.filter(r => !r.choice);
    expect(outside.map(r => [r.amounts?.[0]?.quantity?.value, r.schedule?.recurrence?.clocks])).toEqual([[3, ["11:00:00"]]]);
    const choices = members.filter(r => r.choice);
    expect(choices.map(r => r.amounts?.[0]?.quantity?.value)).toEqual([1,2]);
    const required = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(required);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(required);
    for (const [index, row] of choices.entries()) {
      const selected = row.choice!;
      const options = { ...query, alternativeChoices: { [selected.groupId]: selected.branchId } };
      const due = nextDueDosesDetailed(dosage, { ...options, limit: 3 });
      expect(due.map(r => [r.time.slice(8,16), r.administration.amounts?.[0]?.quantity?.value])).toEqual(index
        ? [["01T09:00",2],["01T11:00",3],["01T17:00",2]]
        : [["01T07:30",1],["01T11:00",3],["01T21:30",1]]);
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(index ? 26 : 12);
    }
  }
});

it("retains incompatible medication units when the separate clock belongs to a different form", () => {
  for (const dosage of views(daily.replace("tablets","capsules") + ". " + choice)) {
    const course = importCanonicalCourse(dosage);
    const rows = course.stages.reduce((rs, stage) => rs.concat(stage.administrations),
      [] as typeof course.stages[0]["administrations"]);
    for (const row of rows.filter(r => r.choice)) {
      const c = row.choice!, q = { ...query, alternativeChoices: { [c.groupId]: c.branchId } };
      expect(nextDueDosesDetailed(dosage, { ...q, limit: 3 })[1].administration.amounts?.[0]?.quantity)
        .toMatchObject({ value: 3, unit: "cap" });
      expect(() => calculateTotalUnits({ ...q, dosage })).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  }
});

it("does not turn an explicit sequence into simultaneous independently timed regimens", () => {
  for (const dosage of views(en + ", then " + daily)) {
    const due = nextDueDosesDetailed(dosage, { ...query, limit: 8 });
    expect(due.map(d => [d.time.slice(8,16), d.administration.amounts?.[0]?.quantity?.value]).slice(-2))
      .toEqual([["04T11:00",3],["05T11:00",3]]);
  }
});
