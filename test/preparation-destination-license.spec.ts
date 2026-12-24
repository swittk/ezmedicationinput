import {expect,it} from "vitest";
import {AdviceArgumentRole,parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,type ParseOptions} from "../src";
const query={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
function wires(source:string,options?:ParseOptions){
 const p=parseSig(source,options);
 return [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
}
function check(d:any,v:number){
 const a=importCanonicalCourse(d).stages.flatMap(s=>s.administrations);
 expect(a.flatMap(r=>r.amounts??[]).map(x=>[x.quantity.value,x.quantity.unit])).toEqual(v?[[v,"mL"]]:[]);
 if(v){
  const g=a.find(r=>r.amounts?.length)!.syntax!.instructionGraph!,dose=g.primaryOwnership!.dose!;
  const supplier=g.actions[dose.actionIndex],consumer=g.actions[g.primaryOwnership!.administrationActionIndex!];
  expect(supplier.predicate.lemma).toBe("pour");expect(supplier.args.some(a=>a.role==="destination")).toBe(true);
  expect(consumer.predicate.lemma).not.toBe("pour");expect(calculateTotalUnits({...query,dosage:d}).totalUnits).toBe(2*v);
 }
}
it.each(["Pour 2 mL into a cup then drink at noon","Pour 2 mL into your palm then apply at noon","เทลงถ้วย 2 มิลลิลิตร จากนั้นดื่มทางปาก ตอนเที่ยง."])("preserves the amount, holding place and true patient on all wires and fresh labels: %s",source=>{
 for(const d of wires(source)){check(d,2);for(const locale of ["en","th"] as const){const text=formatSig(d,"long",{locale,realizationMode:"normalized"});check(parseSig(text,{locale}).fhirNext,2);}}
});
it("does not turn arbitrary same-code anatomy, an unknown noun or an overridden vessel into a reusable preparation",()=>{
 for(const holding of [true,undefined] as const){
  const opts={siteCodeMap:{"clinic region":{text:"clinic region",coding:{system:"urn:clinic",code:"same"},preparationSurface:holding}}};
  for(const d of wires("Pour 2 mL onto clinic region then drink at noon",opts))check(d,holding?2:0);
 }
 for(const role of [AdviceArgumentRole.Container,AdviceArgumentRole.Object,AdviceArgumentRole.Time]){
  for(const d of wires("Pour 2 mL into cup then drink at noon",{instructionConceptMap:{cup:{role,display:"Clinic cup",code:"clinic-cup"}}}))check(d,role===AdviceArgumentRole.Container?2:0);
 }
 for(const d of wires("Pour 2 mL into blorza then drink at noon"))check(d,0);
});
it("uses the same original qualified container as equipment or a holding place, never as a dose",()=>{
 for(const d of wires("Rinse the measuring cup with water, then discard the water.")){
  const observe=(value:any)=>{
    const rows=importCanonicalCourse(value).stages.flatMap(s=>s.administrations);expect(rows.flatMap(r=>r.amounts??[])).toEqual([]);
    const g=rows.flatMap(r=>r.syntax?.instructionGraph?[r.syntax.instructionGraph]:[]).find(g=>g.actions.length===2)!;
    expect(g.actions.map(a=>a.predicate.lemma)).toEqual(["rinse","discard"]);expect(g.actions[0].args.some(a=>a.role==="container"&&a.text.indexOf("measuring cup")>=0)).toBe(true);
    expect(g.actions[0].args.some(a=>a.role==="substance"&&a.conceptId==="water"&&a.relation==="with")).toBe(true);
    expect(g.actions[1].args.some(a=>a.role==="substance"&&a.conceptId==="water"&&!a.relation)).toBe(true);
  };observe(d);for(const locale of ["en","th"] as const)observe(parseSig(formatSig(d,"long",{locale,realizationMode:"normalized"}),{locale}).fhirNext);
 }
 for(const d of wires("Pour 2 mL into a measuring cup then drink at noon"))check(d,2);
});
it("keeps the same portion, palm, patient and both dayparts when the own label moves the affected site after Time",()=>{
 const expected=(w:any)=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const amounts=rows.flatMap(r=>r.amounts??[]);expect(amounts).toHaveLength(1);
  expect(amounts[0].range).toMatchObject({low:{value:1,unit:"mL"},high:{value:2,unit:"mL"}});
  const m=rows.find(r=>r.amounts?.length)!;expect(m.target?.text).toBe("affected area");expect(m.schedule?.recurrence?.anchors).toEqual(["MORN","EVE"]);
  const g=m.syntax!.instructionGraph!,owned=g.primaryOwnership!;expect(g.actions[owned.dose!.actionIndex].predicate.lemma).toBe("pour");expect(g.actions[owned.administrationActionIndex!].predicate.lemma).toBe("apply");
  expect(g.actions[owned.dose!.actionIndex].args.some(a=>a.role==="destination")).toBe(true);
  expect(calculateTotalUnits({...query,durationValue:7,dosage:w})).toMatchObject({totalUnits:28,unit:"mL"});
 };
 for(const d of wires("เท 1-2 มล. ลงฝ่ามือ แล้วทาบริเวณที่มีอาการ เช้าเย็น")){
  expected(d);for(const locale of ["en","th"] as const){const text=formatSig(d,"long",{locale,realizationMode:"normalized"});expected(parseSig(text,{locale}).fhirNext);}
 }
});
