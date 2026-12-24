import { expect, it } from "vitest";
import { formatSig, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const at = "2027-01-04T00:00:00Z", q = { timeZone: "UTC", orderedAt: at, from: at, limit: 2,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day, eventClock: { ACV: "17:00", PCM: "08:30", CV: "18:00" } };
function views(t: string) {
  const p = parseSig(t, { locale: "th" });
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each([
  ["ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด", "ACV", "17:00"],
  ["วันละ 1 เม็ด ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ", "ACV", "17:00"],
  ["ควรกินก่อนอาหารเย็นเมื่อมีอาการ วันละ 1 เม็ด", "ACV", "17:00"],
  ["ควร take ก่อนอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด", "ACV", "17:00"],
  ["ควรกิน before dinner เมื่อมีอาการ วันละ 1 เม็ด", "ACV", "17:00"],
  ["ควรกิน หลังอาหารเช้า เมื่อมีอาการ วันละ 1 เม็ด", "PCM", "08:30"],
  ["ควรกิน พร้อมอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด", "CV", "18:00"]
])("keeps the recommended event and daily PRN opportunities from the same measured administration: %s", (t, anchor, clock) => {
  for (const w of views(t)) {
    const [row] = importCanonicalCourse(w).stages[0].administrations;
    expect(row.method?.text?.toLowerCase()).toBe("take");
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.asNeeded).toBe(true);
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", anchors: [anchor] });
    expect(nextDueDosesDetailed(w, q).map(d => [d.time, d.asNeeded])).toEqual([
      ["2027-01-04T" + clock + ":00+00:00", true], ["2027-01-05T" + clock + ":00+00:00", true]]);
    expect(calculateTotalUnits({ dosage: w, ...q })).toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "maximum" });
  }
});
it("does not schedule a negated recommendation or supply a missing tablet", () => {
  for (const t of ["ไม่ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด", "ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ"]) {
    for (const w of views(t)) {
      expect(nextDueDosesDetailed(w,q)).toEqual([]);
      expect(() => calculateTotalUnits({ ...q, dosage:w })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  }
});
it("does not choose one of two expressly offered meals", () => {
  for (const w of views("ควรกิน ก่อนอาหารเช้าหรือก่อนอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด")) {
    expect(() => nextDueDosesDetailed(w,q)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  }
});

it("the optional symptomatic dose and the independent mandatory noon dose keep their own original quantities on fresh labels",()=>{
 const needed="วันละ 1 เม็ด ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ",mandatory="Take 2 tablets at noon for 2 days";
 function check(w:ReturnType<typeof views>[number]){
  const doses=nextDueDosesDetailed(w,{...q,limit:4}).map(d=>[d.time.slice(11,16),d.administration.amounts?.[0]?.quantity.value,d.asNeeded]);
  expect(doses).toEqual([["12:00",2,false],["17:00",1,true],["12:00",2,false],["17:00",1,true]]);
  expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:6,quantityKind:"maximum"});
  const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(a=>a.asNeeded)!;
  const f=m.syntax?.instructionGraph?.actions.find(a=>a.modality==="should");
  expect(f?.predicate.lemma).toBe("take");
  expect(m.syntax?.prn?.reasons?.[0]?.predicate).toMatchObject({role:"condition",conceptId:"contextually-affected"});
 }
 for(const initial of [mandatory+". "+needed,needed+". "+mandatory]){
  for(const w of views(initial)){check(w);for(const locale of ["en","th"]){
   const p=parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale});
   for(const c of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])check(c);
  }}
 }
});
it("requires an original finite medication to receive a fronted amount; neither a bare count nor a care head borrows it",()=>{
 for(const s of ["1 tablet wash hands.","2 times should take before dinner.","If affected, take 2 tablets at noon."]){
  const p=parseSig(s);for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
   expect(nextDueDosesDetailed(w,q)).toEqual([]);
   expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(a=>a.asNeeded)).toBe(false);
  }
 }
 for(const w of views("1 เม็ด ควรกิน ก่อนอาหารเย็น"))expect(nextDueDosesDetailed(w,q).map(d=>[d.time.slice(11,16),d.asNeeded])).toEqual([["17:00",false],["17:00",false]]);
});
