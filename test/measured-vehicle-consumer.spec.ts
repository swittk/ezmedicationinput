import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] }, byCode: { BID: ["08:00", "20:00"] } } };

it.each([
  ["Measure 2.5 mL, mix with juice and drink twice daily", 2.5, "juice"],
  ["Measure 5 mL, mix with water and juice and drink twice daily", 5, "water and juice"],
  ["Measure 5 mL, mix with milk then drink immediately BID", 5, "milk"],
  ["Measure 5 mL then mix with water then drink BID", 5, "water"],
  ["ตวง 5 มล, ผสมกับน้ำและดื่มวันละ 2 ครั้ง", 5, "น้ำ"],
  ["ตวง 5 มล ผสมกับน้ำ แล้วดื่ม วันละ 2 ครั้ง", 5, "น้ำ"]
] as const)("keeps the measured portion through its vehicle to the actual consumer in %s", (source, ml, liquid) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course, p.fhir, p.fhirNext]) {
    const input = JSON.parse(JSON.stringify(data));
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const [row] = members;
    expect(row.amounts).toMatchObject([{ quantity: { value: ml, unit: "mL" } }]);
    expect(row.method?.text).toBe("Drink");
    const actions = row.syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(a => a.predicate.lemma)).toEqual(["measure", "mix", "drink"]);
    expect(actions[0].args).toMatchObject([{ role: "amount", quantity: { value: ml, unit: "mL" } }]);
    expect(actions[1].args).toMatchObject([{ text: liquid }]);
    expect(actions[1].args[0].quantity).toBeUndefined();
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(nextDueDoses(input, query)).toEqual(["01", "02"].flatMap(day =>
      ["08", "20"].map(hour => `2027-01-${day}T${hour}:00:00+00:00`)));
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: ml * 4, unit: "mL" });
    for (const locale of ["en", "th"] as const) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text).toMatch(locale === "en" ? /measure.*mix.*drink/i : /ตวง.*ผสม.*ดื่ม/u);
      if (source.includes("immediately")) expect(text).toMatch(/immediately|ทันที/u);
    }
  }
});

it("keeps the vehicle without inventing a cadence", () => {
  const p = parseSig("Measure 5 mL, mix with water and drink");
  const [member] = p.meta.canonical.course!.stages[0].administrations;
  expect(member.amounts).toMatchObject([{ quantity: { value: 5, unit: "mL" } }]);
  expect(member.method?.text).toBe("Drink");
  expect(member.schedule?.recurrence?.frequency).toBeUndefined();
  expect(nextDueDoses(p.fhirNext, query)).toEqual([]);
});

it("does not replace a separately measured recipient portion", () => {
  const p = parseSig("Measure 5 mL, mix with water and drink 2 mL twice daily");
  const wires=(parsed:ReturnType<typeof parseSig>)=>[parsed.meta.canonical.course!,parsed.fhir,parsed.fhirNext,toFhirR5Dosages(parsed.fhirNext)];
  const check=(data:ReturnType<typeof wires>[number])=>{
    const input=JSON.parse(JSON.stringify(data)),members=importCanonicalCourse(input).stages.flatMap(s=>s.administrations);
    const recipients=members.filter(a=>a.amounts?.length);
    expect(recipients).toHaveLength(1);
    expect(recipients[0]).toMatchObject({method:{text:"Drink"},amounts:[{quantity:{value:2,unit:"mL"}}],schedule:{recurrence:{frequency:2,period:1,periodUnit:"d"}}});
    const actions=members.flatMap(m=>m.syntax?.instructionGraph?.actions??[]);
    expect(actions.find(a=>a.predicate.lemma==="measure")?.args).toEqual(expect.arrayContaining([expect.objectContaining({role:"amount",quantity:expect.objectContaining({value:5,unit:"mL"})})]));
    expect(actions.find(a=>a.predicate.lemma==="mix")?.args).toEqual(expect.arrayContaining([expect.objectContaining({role:"substance",conceptId:"water"})]));
    expect(nextDueDoses(input,query)).toEqual(["01","02"].flatMap(d=>["08","20"].map(t=>`2027-01-${d}T${t}:00:00+00:00`)));
    expect(calculateTotalUnits({dosage:input,...query,durationValue:2,durationUnit:FhirPeriodUnit.Day})).toMatchObject({totalUnits:8,unit:"mL"});
  };
  for(const data of wires(p)){
    check(data);
    for(const locale of ["en","th"] as const){
      const text=formatSig(JSON.parse(JSON.stringify(data)),"long",{locale,realizationMode:"normalized"});
      for(const reopened of wires(parseSig(text,{locale})))check(reopened);
    }
  }
});

it.each([
  ["Measure 10 mL, mix with water and juice twice daily", "water and juice"],
  ["ตวง 5 มล, ผสมกับน้ำและน้ำผลไม้วันละ 2 ครั้ง", "น้ำและน้ำผลไม้"]
])("keeps the second liquid on the mixing step in %s", (source, liquids) => {
  const p = parseSig(source);
  const [member] = p.meta.canonical.course!.stages[0].administrations;
  expect(member.method).toBeUndefined();
  const actions = member.syntax?.instructionGraph?.actions ?? [];
  expect(actions.find(a => a.predicate.lemma === "mix")?.args[0].text).toBe(liquids);
  expect(actions.some(a => a.predicate.lemma === "drink")).toBe(false);
});
