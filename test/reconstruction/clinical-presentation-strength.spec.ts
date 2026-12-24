import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDosesDetailed} from "../../src";
const query={from:"2027-01-04",orderedAt:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:4};
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function rows(w:ReturnType<typeof wires>[number]){return importCanonicalCourse(w).stages.flatMap(s=>s.administrations);}
it.each([
 ["Take 1 tablet of 500 mg twice daily","500 mg",1,"tab","product-strength"],
 ["Take 1/2 tablet of 250 mg twice daily","250 mg",0.5,"tab","product-strength"],
 ["Take 5 mL of 125 mg / 5 mL twice daily","125 mg / 5 mL",5,"mL","product-concentration"],
 ["Take 1 tablet of 500mg / 125mg twice daily","500mg / 125mg",1,"tab","product-strength"],
 ["Take 2 tablets of 50mg+125mg+10mg twice daily","50mg+125mg+10mg",2,"tab","product-strength"],
 ["Take 5 mL of 125 mg+55 mg/5 mL twice daily","125 mg+55 mg/5 mL",5,"mL","product-concentration"],
 ["Take 2 250 mg tablets twice daily","250 mg",2,"tab","product-strength"],
 ["Take 2 × 250 mg tablets twice daily","250 mg",2,"tab","product-strength"],
 ["Take 2 x 500 mg capsules twice daily","500 mg",2,"cap","product-strength"],
 ["Take 1/2 * 250 mg tablet twice daily","250 mg",0.5,"tab","product-strength"],
 ["Take 1 tablet (500 mg) twice daily","500 mg",1,"tab","product-strength"],
 ["Take 5 mL of 125 mg/5 mL twice daily","125 mg/5 mL",5,"mL","product-concentration"],
 ["รับประทาน 1 เม็ด ขนาด 500 มก. วันละ 2 ครั้ง","500 มก.",1,"tab","product-strength"]
] as const)("supplies the original presentation, not a second dose of ingredient: %s",(s,strength,value,unit,code)=>{
 function check(w:ReturnType<typeof wires>[number]){const ds=rows(w).filter(a=>a.amounts?.length);
  expect(ds).toHaveLength(1);expect(ds[0].amounts).toMatchObject([{quantity:{value,unit}}]);
  expect(ds[0].additionalInstructions?.filter(i=>i.coding?.some(c=>c.code===code)).map(i=>i.text)).toEqual(["Product strength "+strength]);
  expect(nextDueDosesDetailed(w,query).map(v=>v.time.slice(11,16))).toEqual(["08:00","20:00","08:00","20:00"]);
  expect(calculateTotalUnits({...query,dosage:w})).toMatchObject({totalUnits:4*value,unit});
 }
 const raw=wires(s);for(const w of raw){check(w);for(const locale of ["en","th"]){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"});expect(label.split(strength)).toHaveLength(2);
  for(const next of wires(label,locale))check(next);
 }}
});
it("an original unit period is not an authorisation to fuse two prescriptions",()=>{
 const a=rows(wires("Take 500 มก. Take 1 tablet at noon.","en")[0]).filter(a=>a.amounts?.length);
 expect(a.map(x=>x.amounts![0].quantity)).toMatchObject([{value:500,unit:"mg"},{value:1,unit:"tab"}]);
});
it.each(["Take 5 mL of 125 mg twice daily","Do not take 1 tablet of 500 mg twice daily"])("a mass is not a volume concentration, and a prohibition is not a second administration: %s",s=>{
 for(const w of wires(s))expect(rows(w).some(a=>a.amounts?.some(q=>q.quantity?.value===125||q.quantity?.value===500))).toBe(false);
});

it("honors an independently edited wire dose and note without converting prior strength into a liquid concentration",()=>{
 const original=parseSig("Take 1 tablet of 500 mg twice daily");
 for(const w of [JSON.parse(JSON.stringify(original.fhir)),JSON.parse(JSON.stringify(original.fhirNext))]){
   const d=Array.isArray(w)?w[0]:w.step[0].component[0];
   d.doseAndRate[0].doseQuantity={value:7,unit:"mL",code:"mL",system:"http://unitsofmeasure.org"};
   d.additionalInstruction.push({text:"Review appointment tomorrow"});
   const label=formatSig(w,"long",{locale:"en",realizationMode:"normalized"});
   expect(label).toContain("7 mL");expect(label).toContain("Product strength 500 mg");expect(label).toContain("Review appointment tomorrow");
   expect(label).not.toContain("mL of 500 mg");expect(label).not.toContain("1 tablet");
   expect(calculateTotalUnits({...query,dosage:w})).toMatchObject({totalUnits:28,unit:"mL"});
 }
});

it.each([
 ["Do not take 1 tablet of 500 mg twice daily. Take 1 tablet at noon.","500 mg","product-strength",1],
 ["Do not take 1 tablet of 500 mg/125 mg at noon. Take 1 tablet at noon.","500 mg/125 mg","product-strength",1],
 ["Do not take 2 x 500 mg tablets at noon. Take 2 250 mg tablets at noon.","500 mg","product-strength",2],
 ["Take 1 tablet of 250 mg at noon. Do not take 1 tablet of 500 mg at noon.","500 mg","product-strength",1],
 ["Do not take 5 mL of 125 mg/5 mL at noon. Take 1 tablet at noon.","125 mg/5 mL","product-concentration",1],
] as const)("keeps the warning on its own qualified amount across detached labels: %s",(source,strength,code,positive)=>{
 function check(w:ReturnType<typeof wires>[number]) {
   const rs=rows(w),acts=rs.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).filter(x=>x.polarity==="negate");
   const amounts=acts.flatMap(a=>a.args).filter(a=>a.role==="amount");
   expect(amounts.flatMap(a=>a.components??[])).toContainEqual(expect.objectContaining({role:"qualifier",text:strength,coding:expect.objectContaining({code})}));
   expect(rs.flatMap(r=>r.amounts??[]).map(a=>a.quantity)).toMatchObject([{value:positive,unit:"tab"}]);
   expect(nextDueDosesDetailed(w,query).map(v=>v.time.slice(11,16))).toEqual(["12:00","12:00","12:00","12:00"]);
   expect(calculateTotalUnits({...query,dosage:w})).toMatchObject({totalUnits:2*positive,unit:"tab"});
 }
 for(const w of wires(source)){check(w);for(const locale of ["en","th"]){
   const label=formatSig(w,"long",{locale,realizationMode:"normalized"});expect(label.split(strength)).toHaveLength(2);
   for(const r of wires(label,locale))check(r);
 }}
});
it("renders the current structured warning qualifier after a detached FHIR edit",()=>{
 const p=parseSig("Do not take 1 tablet of 500 mg at noon. Take 1 tablet at midnight.");
 function edit(x:any):number{
   if(!x||typeof x!=="object")return 0;
   if(x.extension?.some?.((v:any)=>v.valueCoding?.code==="product-strength")){
     const text=x.extension.find((v:any)=>v.url==="text");if(text?.valueString==="500 mg"){text.valueString="250 mg";return 1;}
   }
   return Object.values(x).reduce<number>((n,v)=>n+edit(v),0);
 }
 for(const w of [JSON.parse(JSON.stringify(p.fhir)),JSON.parse(JSON.stringify(p.fhirNext))]){
   expect(edit(w)).toBeGreaterThan(0);
   for(const locale of ["en","th"]){const l=formatSig(w,"long",{locale,realizationMode:"normalized"});
     expect(l).toContain("250 mg");expect(l).not.toContain("500 mg");}
 }
});
