import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  EventTiming, nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse,
  toFhirR5Dosages, type CanonicalCourse } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 8, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { source: "Take 1 tablet now, repeat 2 tablets daily for 3 days" },
  { source: "Take 1 tablet now, take 2 tablets at bedtime for 3 days" },
  { source: "1 tablet now, 2 tablets daily for 3 days" },
  { source: "กิน 1 เม็ดทันที, กิน 2 เม็ดก่อนนอน 3 วัน" },
  { source: "Take 1 tablet now, repeat 2 tablets if needed for 3 days", prn: true },
  { source: "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดถ้าจำเป็น 3 วัน", prn: true }
])("keeps the course off the preceding immediate dose in $source", ({ source, prn }) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages, rows = [];
    for (const stage of stages) for (const row of stage.administrations) rows.push(row);
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(m => m.schedule?.recurrence?.courseLength?.value)).toEqual([undefined, 3]);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(rows[0].asNeeded).not.toBe(true);
    expect(!!rows[1].asNeeded).toBe(!!prn);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).split("3 days")).toHaveLength(2);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).split("3 วัน")).toHaveLength(2);
    const due = nextDueDoses(dosage, query);
    expect(due[0]).toBe("2027-01-01T00:00:00+00:00");
    if (prn) {
      expect(due).toHaveLength(1);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    } else {
      expect(due).toHaveLength(4);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 7, quantityKind: "scheduled" });
    }
  }
});

it("retains a common course on two recurring positions", () => {
  for (const dosage of views("Take 1 tablet in the morning and 2 tablets in the evening for 3 days")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(m => m.schedule?.recurrence?.courseLength?.value)).toEqual([3, 3]);
    expect(nextDueDoses(dosage, query)).toHaveLength(6);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});

it("retains the choice between a point and a three-day course", () => {
  for (const dosage of views("Take 1 tablet now or take 2 tablets daily for 3 days")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(m => m.schedule?.recurrence?.courseLength?.value)).toEqual([undefined, 3]);
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it.each([
  { source: "1 tablet now, 2 tablets daily for 3 days", firstUnit:"tab", daily:[2] },
  { source: "1 capsule now, 2 tablets daily for 3 days", firstUnit:"cap", daily:[2] },
  { source: "1 tablet now, 2 tablets morning, 3 tablets evening for 3 days", firstUnit:"tab", daily:[2,3] }
])("retains the separate order visit and the whole recurring suffix across normalized carriers: $source", ({source,firstUnit,daily}) => {
  const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));
  function check(w:ReturnType<typeof wires>[number]){
    const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(rows.map(m=>m.schedule?.recurrence?.courseLength?.value)).toEqual([undefined,...daily.map(()=>3)]);
    const due=nextDueDosesDetailed(w,{...query,eventClock:{MORN:"07:10",EVE:"18:24"}});
    expect(due.map(e=>[e.time.slice(0,10),e.administration.amounts?.[0]?.quantity.value,e.administration.amounts?.[0]?.quantity.unit])).toEqual([
      ["2027-01-01",1,firstUnit],...["01","02","03"].flatMap(d=>daily.map(value=>["2027-01-"+d,value,"tab"]))]);
    expect(due[0].time).toBe("2027-01-01T00:00:00+00:00");
    if(firstUnit==="tab")expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(1+3*daily.reduce((a,b)=>a+b));
    else expect(()=>calculateTotalUnits({...query,dosage:w})).toThrowError(expect.objectContaining({code:"incompatible-dose-units"}));
  }
  const p=parseSig(source);for(const w of wires(p)){check(w);for(const locale of ["en","th"] as const){
    const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
    const q=parseSig(label,{locale});expect(q.meta.leftoverText,label).toBeFalsy();for(const fresh of wires(q))check(fresh);
  }}
});

it("uses the clinic lunch clock when opening a finite course after an immediate dose", () => {
  const tablets = (value: number) => [{ quantity: { value, unit: "tab" } }];
  const course: CanonicalCourse = { kind: "course", stages: [
    { administrations: [{ kind: "administration", amounts: tablets(1),
      schedule: { recurrence: { anchors: [EventTiming.Immediate] } } }] },
    { administrations: [{ kind: "administration", amounts: tablets(2), schedule: {
      code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] },
      recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
        anchors: [EventTiming.Noon, EventTiming.Lunch], courseLength: { value: 2, unit: "d" } }
    } }] }
  ] };
  const { fhir, fhirNext } = projectCanonicalCourse(course);
  const atNoon = { ...query, eventClock: { CD: "12:00" } };
  const separate = { ...query, eventClock: { CD: "12:30" } };
  const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
  const expected = ["2027-01-01T00:00:00+00:00", "2027-01-01T12:00:00+00:00", "2027-01-02T12:00:00+00:00"];
  for (const dosage of [course, structuredClone(fhir), structuredClone(fhirNext)]) {
    expect(nextDueDoses(dosage, atNoon)).toEqual(expected);
    expect(nextDueDosesDetailed(dosage, atNoon).map(item => item.time)).toEqual(expected);
    expect(calculateTotalUnits({ ...atNoon, dosage }).totalUnits).toBe(5);
    expect(() => nextDueDoses(dosage, separate)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...separate, dosage })).toThrowError(conflict);
  }
});
