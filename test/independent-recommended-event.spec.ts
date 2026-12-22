import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const first = "ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด", second = "วันละ 1 เม็ด ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ";
const tab = "Take 2 tablets at 12:00 for 2 days", cap = "Take 2 capsules at 12:00 for 2 days";
const day = "2027-01-04T00:00:00Z", query = { timeZone: "UTC", orderedAt: day, from: day,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day, limit: 4, eventClock: { ACV: "17:00", PCM: "08:30" } };
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each([
  [tab + ". " + first, "tab"], [first + ". " + tab, "tab"], [second + ". " + cap, "cap"],
  [cap + ". " + second, "cap"], [cap + ". " + second + ".", "cap"], [tab + "; " + second, "tab"],
  [tab + ". " + first.replace("ก่อนอาหารเย็น", "before dinner"), "tab"]
])("keeps the independent noon dose mandatory and the recommended dose optional at its own meal: %s", (text, unit) => {
  for (const w of views(text)) {
    const rows = importCanonicalCourse(w).stages.flatMap(s => s.administrations);
    const prn = rows.filter(r => r.asNeeded);
    expect(prn).toHaveLength(1);
    expect(prn[0].schedule?.recurrence?.anchors).toEqual(["ACV"]);
    expect(prn[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(prn[0].syntax?.instructionGraph?.actions[0].modality).toBe("should");
    expect(nextDueDosesDetailed(w, query).map(d => [d.time.slice(0,16), d.asNeeded, d.administration.amounts?.[0]?.quantity?.value])).toEqual([
      ["2027-01-04T12:00", false, 2], ["2027-01-04T17:00", true, 1],
      ["2027-01-05T12:00", false, 2], ["2027-01-05T17:00", true, 1]]);
    if (unit === "tab") expect(calculateTotalUnits({ ...query, dosage: w })).toMatchObject({ totalUnits: 6, quantityKind: "maximum" });
    else expect(() => calculateTotalUnits({ ...query, dosage: w })).toThrowError(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});
it("does not move the local condition onto either surrounding measured dose", () => {
  for (const w of views(cap + ". " + first + ". Take 3 tablets at 08:00 for 1 day")) {
    const rows = importCanonicalCourse(w).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, !!r.asNeeded])).toEqual([[2,false],[1,true],[3,false]]);
    expect(nextDueDosesDetailed(w, query).map(d => [d.time.slice(11,16),d.asNeeded])).toEqual([
      ["08:00",false],["12:00",false],["17:00",true],["12:00",false]]);
  }
});
it("keeps two separately recommended meals optional, each at its own event", () => {
  for (const w of views(first + ". " + second.replace("ก่อนอาหารเย็น", "หลังอาหารเช้า"))) {
    expect(nextDueDosesDetailed(w, query).map(d => [d.time.slice(11,16),d.asNeeded])).toEqual([
      ["08:30",true],["17:00",true],["08:30",true],["17:00",true]]);
    expect(calculateTotalUnits({ ...query, dosage:w })).toMatchObject({ totalUnits:4, quantityKind:"maximum" });
  }
});
it("does not select an explicit alternative meal or turn an unknown amount into a tablet", () => {
  for (const w of views(tab + ". " + first.replace("ก่อนอาหารเย็น", "ก่อนอาหารเช้าหรือก่อนอาหารเย็น")))
    expect(() => nextDueDosesDetailed(w, query)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  for (const w of views(tab + ". " + second.replace("1 เม็ด", "Zorbix")))
    expect(calculateTotalUnits({ ...query, dosage:w })).toMatchObject({ totalUnits:4, unit:"tab", quantityKind:"scheduled" });
});
