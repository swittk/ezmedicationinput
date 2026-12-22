import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const day = "2027-01-04T00:00:00Z", q = { orderedAt: day, from: day, timeZone: "UTC", limit: 4,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day, eventClock: { HS: "22:00", ACM: "07:00" } };
const night = "Swallow 1 tablet whole at bedtime at the same time every day";
const other = "Take 2 capsules at 12:00 for 2 days";
function fresh(source: string, options?: Parameters<typeof parseSig>[1]) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each([
  [night, "22:00", "tab"], [night.replace("tablet","capsule"), "22:00", "cap"],
  ["Swallow 1 tablet whole before breakfast at the same time every day.", "07:00", "tab"],
  ["Take 1 tablet at 22:30 at the same time every day.", "22:30", "tab"],
  ["กิน 1 เม็ดเวลา 22:30 เวลาเดิมทุกวัน", "22:30", "tab"]
])("uses the stated dose and its own position, not an unattached same-time reminder: %s", (text, clock, unit) => {
  for (const w of fresh(text)) {
    const row = importCanonicalCourse(w).stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(nextDueDosesDetailed(w, { ...q, limit: 2 }).map(d => d.time.slice(0,16))).toEqual([
      "2027-01-04T" + clock, "2027-01-05T" + clock ]);
    expect(calculateTotalUnits({ ...q, dosage: w }).totalUnits).toBe(2);
    expect(formatSig(w, "long", {locale:"en",realizationMode:"normalized"}).split("at the same time")).toHaveLength(2);
  }
});
it.each([other + ". " + night, night + ". " + other])("does not copy a different medicine's noon clock into a self-positioned instruction: %s", text => {
  for (const w of fresh(text)) {
    expect(nextDueDosesDetailed(w, q).map(d => [d.time.slice(11,16), d.administration.amounts?.[0]?.quantity?.value])).toEqual([
      ["12:00",2],["22:00",1],["12:00",2],["22:00",1]]);
    expect(() => calculateTotalUnits({ ...q, dosage:w })).toThrowError(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});
it("does not turn a negative instruction into a measured bedtime dose", () => {
  for (const w of fresh("Do not swallow 1 tablet whole at bedtime at the same time every day.")) {
    expect(nextDueDosesDetailed(w,q)).toEqual([]);
    expect(() => calculateTotalUnits({ ...q, dosage:w })).toThrowError(expect.objectContaining({code:"missing-dose"}));
  }
});
it("preserves a real explicit choice rather than using the last mentioned time", () => {
  for (const w of fresh("Swallow 1 tablet whole at bedtime or at 08:00 at the same time every day.")) {
    expect(() => nextDueDosesDetailed(w,q)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  }
});

const water = "Swallow 1 tablet with 200 mL water before breakfast at the same time every day";
it.each([water, "กลืน 1 เม็ดพร้อมน้ำ 200 มล. ก่อนอาหารเช้า เวลาเดิมทุกวัน", "If dizzy, " + water])(
  "keeps the selected water, breakfast and reminder separate on the same medication: %s", source => {
    for (const w of fresh(source)) {
      const row = importCanonicalCourse(w).stages[0].administrations[0];
      expect(row.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});
      expect(!!row.asNeeded).toBe(source.startsWith("If dizzy"));
      expect(row.schedule?.recurrence).toMatchObject({frequency:1,period:1,periodUnit:"d",anchors:["ACM"]});
      const en = formatSig(w,"long",{locale:"en",realizationMode:"normalized"});
      const th = formatSig(w,"long",{locale:"th",realizationMode:"normalized"});
      for (const phrase of ["200 mL water","before breakfast","at the same time"]) expect(en.split(phrase)).toHaveLength(2);
      for (const phrase of ["ก่อนอาหารเช้า","เวลาเดิม"]) expect(th.split(phrase)).toHaveLength(2);
      expect(nextDueDosesDetailed(w,{...q, limit:2}).map(d=>d.time.slice(11,16))).toEqual(["07:00","07:00"]);
      expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(2);
    }
  });
it.each([water + ". " + other, other + ". " + water])("keeps independent noon capsules on their own prescription: %s", source => {
  for(const w of fresh(source)) {
    expect(nextDueDosesDetailed(w,q).map(d=>{const amount=d.administration.amounts?.[0]?.quantity;
      return [d.time.slice(11,16),amount?.value,amount?.unit];})).toEqual([
      ["07:00",1,"tab"],["12:00",2,"cap"],["07:00",1,"tab"],["12:00",2,"cap"]]);
    expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"incompatible-dose-units"}));
  }
});
it("honors a registered whole Time instead of selecting its internal breakfast", () => {
  const source = water, options = {instructionConceptMap:{"breakfast at the same time":{
    code:"clinic-time",display:"clinic treatment",role:AdviceArgumentRole.Time,coding:{system:"urn:clinic:time",code:"x"}}}};
  for(const w of fresh(source, options)) {
    const r=importCanonicalCourse(w).stages[0].administrations[0];
    expect(r.schedule?.recurrence?.anchors ?? []).toEqual([]);
    expect(r.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});
    expect(formatSig(w,"long",{locale:"en",realizationMode:"normalized"})).toContain("clinic treatment");
    expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(2);
  }
});
it("does not schedule a forbidden accompanied dose", () => {
  for(const w of fresh("Do not " + water)) {
    expect(nextDueDosesDetailed(w,q)).toEqual([]);
    expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"missing-dose"}));
  }
});
