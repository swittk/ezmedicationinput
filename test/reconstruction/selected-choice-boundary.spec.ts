import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,formatSigBatch} from "../../src";
it.each([false,true])("separates an independent schedule from the complete choice in every detached long label (%s)",choiceFirst=>{
 const fixed="Take 2 tablets at noon on Tuesday",choice="Choose one: Take 1 tablet at 08:00 on Monday or take 1 tablet at 20:00 on Monday";
 const parsed=parseSig(choiceFirst?choice+". "+fixed+".":fixed+". "+choice+".");
 const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
 function check(w:any){const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(x=>x.amounts?.length);
 expect(a.filter(x=>!x.choice)).toHaveLength(1);
 const fixed=a.find(x=>!x.choice)!;expect(fixed.amounts![0].quantity.value).toBe(2);expect(fixed.schedule?.recurrence).toMatchObject({dayOfWeek:["tue"],anchors:["NOON"]});
 const arms=a.filter(x=>x.choice);expect(arms.map(x=>x.amounts![0].quantity.value)).toEqual([1,1]);
 expect(arms.map(x=>x.schedule?.recurrence)).toMatchObject([{dayOfWeek:["mon"],clocks:["08:00:00"]},{dayOfWeek:["mon"],clocks:["20:00:00"]}]);
 expect(new Set(arms.map(x=>x.choice!.branchId)).size).toBe(2);expect(new Set(arms.map(x=>x.choice!.groupId)).size).toBe(1);}
 for(const w of wires(parsed)){check(w);for(const locale of ["en","th"]){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),q=parseSig(label,{locale});expect(q.meta.leftoverText,label).toBeFalsy();for(const cold of wires(q))check(cold);}}
 const batch=Array.isArray(parsed.fhir)?parsed.fhir:[parsed.fhir];expect(formatSigBatch(batch,"long",{separator:" / "})).toContain(" / ");
});

it("keeps every independent administration and its own suffix in both detached R5 projections",()=>{
 const left="Take 1 tablet every 6 hours as needed for pain max 3 tablets per day",right="Take 2 tablets at noon";
 for(const s of [left+". "+right,right+". "+left]){
  const p=parseSig(s),rows=[p.fhir,toFhirR5Dosages(p.fhirNext)];
  for(const listed of rows){const w=JSON.parse(JSON.stringify(listed));
   for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale});const q=parseSig(label,{locale});
    for(const cold of [q.fhir,q.fhirNext,q.meta.canonical.course!,toFhirR5Dosages(q.fhirNext)]){
     const meds=importCanonicalCourse(cold).stages.flatMap(x=>x.administrations).filter(x=>x.amounts?.length);
     expect(meds,label).toHaveLength(2);const a=meds.find(x=>x.amounts![0].quantity.value===1)!,b=meds.find(x=>x.amounts![0].quantity.value===2)!;
     expect(a.asNeeded).toBe(true);expect(a.schedule?.recurrence?.period).toBe(6);expect(a.limits?.[0].amount?.value).toBe(3);
     expect(b.schedule?.recurrence?.anchors).toEqual(["NOON"]);expect(b.limits??[]).toHaveLength(0);
    }
   }
  }
 }
});
