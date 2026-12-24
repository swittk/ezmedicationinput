import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { source: "Take 1 tablet now then repeat 2 tablets every 6 hours", interval: true },
  { source: "1 tablet now then repeat 2 tablets every 6 hours", interval: true },
  { source: "กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดทุก 6 ชั่วโมง", interval: true },
  { source: "Take 1 tablet now then repeat 2 tablets daily for 3 days", course: true },
  { source: "กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดวันละครั้ง 3 วัน", course: true },
  { source: "Take 1 tablet now then repeat 2 tablets if needed at bedtime", prn: true },
  { source: "Take 1 tablet now, repeat 2 tablets if needed at bedtime", prn: true },
  { source: "กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดถ้าจำเป็นก่อนนอน", prn: true }
])("expresses the scheduled follow-up once in $source", ({ source, interval, course, prn }) => {
  for (const [index, input] of views(source).entries()) {
    const stages = importCanonicalCourse(input).stages;
    const amounts = [];
    for (const stage of stages) for (const row of stage.administrations) amounts.push(row.amounts?.[0].quantity?.value);
    expect(amounts).toEqual([1, 2]);
    const rows = stages[stages.length - 1].administrations, follow = rows[rows.length - 1];
    expect(follow.syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
    expect(!!follow.asNeeded).toBe(!!prn);
    if (course) expect(follow.schedule?.recurrence?.courseLength).toMatchObject(index === 0
      ? { value: 3, unit: "d" }
      : { value: 3, unit: "days", code: "d", system: "http://unitsofmeasure.org" });
    if (interval) expect(nextDueDosesDetailed(input, query).map(hit => hit.time.slice(11, 16)))
      .toEqual(["00:00", "06:00", "12:00", "18:00"]);
    if (prn) expect(nextDueDosesDetailed(input, { ...query, limit: 2 }).map(hit => [hit.time.slice(11, 16), hit.asNeeded]))
      .toEqual([["00:00", false], ["22:00", true]]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({
      totalUnits: interval ? 7 : 3, quantityKind: prn ? "maximum" : "scheduled"
    });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split("2 tablets")).toHaveLength(2);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split("2 เม็ด")).toHaveLength(2);
  }
});

// An explicit Object owns the full nominal. A second scheduled dose
// would count the same text again as medication (7 tablets in four days).
function procedure(input: ReturnType<typeof views>[number]) {
  const stages = importCanonicalCourse(input).stages;
  expect(stages.map(s => s.administrations.length)).toEqual([1]);
  const row = stages[0].administrations[0];
  expect(row.amounts?.[0].quantity?.value).toBe(1);
  expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
  expect(row.schedule?.recurrence?.period).toBeUndefined();
  expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
  const actions = row.syntax!.instructionGraph!.actions;
  expect(actions).toHaveLength(1);
  expect(actions[0].args).toMatchObject([
    { role: "object", text: "2 tablets" },
    { role: "time", coding: { code: "QD" } },
    { role: "duration", relation: "for", quantity: { value: 3, unit: "d" } }
  ]);
  const window = { ...query, durationValue: 4 };
  expect(nextDueDosesDetailed(input, window)).toHaveLength(1);
  expect(calculateTotalUnits({ ...window, dosage: input }).totalUnits).toBe(1);
  return actions[0];
}

it("schedules the same nominal as an Amount when no Object owns it", () => {
  for (const dosage of views("Take 1 tablet now then repeat 2 tablets daily for 3 days")) {
    expect(calculateTotalUnits({ ...query, durationValue: 4, dosage }).totalUnits).toBe(7);
  }
});

it("keeps a registered object that occupies the same text as a measure", () => {
  const options = { instructionConceptMap: {
    "2 tablets": { code: "whole", role: AdviceArgumentRole.Object, display: "whole" }
  } };
  for (const input of views("Take 1 tablet now then repeat 2 tablets daily for 3 days", options)) {
    expect(procedure(input).args[0].coding?.code).toBe("whole");
  }
});

it("keeps an object-only provider's selected action", () => {
  const options = { instructionActionMap: { retake: { code: "retry", display: "Retake", semanticClass: "repeat",
    procedural: true, realizer: "relation-duration" as const, acceptsAmount: false } } };
  for (const input of views("Take 1 tablet now then retake 2 tablets daily for 3 days", options)) {
    expect(procedure(input).predicate.lemma).toBe("retry");
  }
});

it("uses the declared complete Object only on the selecting procedure, through its translated label",()=>{
 const options:ParseOptions={instructionConceptMap:{"2 tablets":{code:"whole",display:"whole",role:AdviceArgumentRole.Object,
  localeAliases:{th:["กิจกรรมทดสอบ"]},i18n:{th:"กิจกรรมทดสอบ"}}}};
 const tests:[string,number,boolean][]=[
  ["Take 1 tablet now then repeat 2 tablets daily for 3 days",1,true],
  ["Take 2 tablets daily",8,false],["Give 2 tablets daily",8,false],["Apply 2 tablets daily",8,false],["Take 1 tablet now then repeat 3 tablets daily for 3 days",10,false]
 ];
 for(const [source,total,hasObject] of tests){
  const p=parseSig(source,options); const wire=[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
  const inspect=(w:typeof wire[number])=>{
   const f=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
   expect(f.some(a=>a.args.some(arg=>arg.role===AdviceArgumentRole.Object&&arg.coding?.code==="whole"))).toBe(hasObject);
   expect(calculateTotalUnits({...query,durationValue:4,dosage:w}).totalUnits).toBe(total);
  };
  for(const w of wire){inspect(w);for(const locale of ["en","th"] as const){
    const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
    if(hasObject)expect(label).toContain(locale==="th"?"กิจกรรมทดสอบ":"whole");
    const reopened=parseSig(label,{...options,locale});expect(reopened.meta.leftoverText).toBeFalsy();
    for(const v of [reopened.meta.canonical.course!,reopened.fhir,reopened.fhirNext,toFhirR5Dosages(reopened.fhirNext)])inspect(v);
  }}
 }
});

it.each(["2","tablets","3 tablets"])("a partial or different caller original %s cannot override the selected full quantity",surface=>{
 const cfg:ParseOptions={instructionConceptMap:{[surface]:{code:"whole",role:AdviceArgumentRole.Object,display:"whole"}}};
 for(const w of views("Take 1 tablet now then repeat 2 tablets daily for 3 days",cfg)){
  expect(calculateTotalUnits({...query,durationValue:4,dosage:w}).totalUnits).toBe(7);
  expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(r=>r.amounts?.[0].quantity.value===2)).toBe(true);
 }
});
