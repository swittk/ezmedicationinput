import {it,expect} from "vitest";
import {AdviceArgumentRole as R,calculateTotalUnits,formatSig,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const opts={from:"2027-01-01T00:00:00Z",orderedAt:"2027-01-01T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:12};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
it.each([
 ["1 tab PO daily; take with plenty of water",2,true,false],
 ["1 tab PO daily; drink plenty of water",2,false,false],
 ["Take 1 tablet with plenty of water at noon",2,true,true],
 ["Take 1 tablet at noon with water",2,false,true],
 ["Take 1 tablet at noon with other medicines",2,false,true],
 ["Rinse with water at 08:00. Take 2 tablets at noon.",4,false,true],
 ["ล้างด้วยน้ำ เวลา 08:00:00; รับประทานครั้งละ 2 เม็ด ตอนเที่ยง.",4,false,true]
] as const)("keeps the true amount, governed/dietary advice and its actual clock on raw and separate own labels: %s",(text,count,withPlenty,noon)=>{
 const a=parseSig(text);expect(a.meta.leftoverText).toBeUndefined();
 for(const w of wires(a)){const labels=["en","th"].map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}));
  for(const s of [text,...labels]){const r=parseSig(s);expect(r.meta.leftoverText).toBeUndefined();
   for(const x of wires(r)){expect(calculateTotalUnits({...opts,dosage:x}).totalUnits).toBe(count);
    const dates=nextDueDoses(x,opts).filter(t=>t.slice(0,10)<="2027-01-02");expect(dates).toHaveLength(2);if(noon)expect(dates.every(v=>v.slice(11,16)==="12:00")).toBe(true);}
   expect(r.fhir.some(row=>row.additionalInstruction?.some(i=>i.coding?.some(c=>c.code==="419303009")))).toBe(withPlenty);
   if(s===text&&/^1 tab/.test(s))expect(r.meta.canonical.course!.stages.flatMap(st=>st.administrations).find(m=>m.amounts?.length)?.method).toBeUndefined();
  }}
});
it("does not dispense a raw measured hydration, an unsupported product, or a caller-overridden Site as a material",()=>{
 for(const text of ["Drink 500 mL water at noon","Drink water 500 mL at noon","Drink other medicines at noon","Take Zorbix with water at noon"]){
   const a=parseSig(text);expect(a.meta.leftoverText).toBeTruthy();expect(a.fhir.flatMap(r=>r.doseAndRate??[])).toHaveLength(0);}
 const source="Take 1 tablet with clinic tea at noon",map={ "clinic tea":{code:"patient-tea",role:R.Substance,display:"clinic tea",dietaryMaterial:true as const} };
 const a=parseSig(source,{instructionConceptMap:map});expect(a.meta.leftoverText).toBeUndefined();expect(calculateTotalUnits({...opts,dosage:a.fhir}).totalUnits).toBe(2);
 const b=parseSig(source,{instructionConceptMap:{"clinic tea":{code:"clinic-site",role:R.Site}}});expect(b.meta.leftoverText).toBeTruthy();
 expect(parseSig("Take 1 tablet with food as needed for pain").fhir[0].timing?.repeat?.when).toEqual(["C"]);
});
