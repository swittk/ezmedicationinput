import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
const from="2027-01-04T00:00:00Z",q={from,orderedAt:from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function wires(src:string,locale?:string){const p=parseSig(src,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
type Wire=ReturnType<typeof wires>[number];
function each(src:string,check:(w:Wire)=>void){for(const w of wires(src)){check(w);for(const locale of ["en","th"])for(const z of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(z);}}
const row=(w:Wire)=>importCanonicalCourse(w).stages[0].administrations[0];
it.each(["Take 1 tablet as needed for pain up to 4 times daily.","กิน 1 เม็ด เมื่อจำเป็นสำหรับปวด ไม่เกิน 4 ครั้งต่อวัน"])("places the maximum on the real medication and doesn't invent visits: %s",src=>each(src,w=>{
 const m=row(w);expect(m.asNeeded).toBe(true);expect(m.syntax?.prn?.reason?.coding?.code).toBe("22253000");
 expect(m.schedule?.recurrence?.occurrenceCap).toEqual({max:4,period:1,periodUnit:"d"});expect(m.schedule?.recurrence?.frequency).toBeUndefined();
 expect(nextDueDoses(w,{...q,limit:1})).toEqual([]);expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:28,quantityKind:"maximum"});
}));
it("does not consume independent q6 opportunities or relabel them as observed pain frequency",()=>each("Take 1 tablet every 6 hours as needed for pain up to 4 times daily.",w=>{
 const m=row(w);expect(m.syntax?.prn?.reason?.coding?.code).toBe("22253000");expect(m.schedule?.recurrence).toMatchObject({period:6,periodUnit:"h",occurrenceCap:{max:4,period:1,periodUnit:"d"}});
 expect(nextDueDoses(w,{...q,limit:2}).map(t=>t.slice(11,16))).toEqual(["00:00","06:00"]);
}));
it.each([
 ["If pain occurs up to 4 times a day, take 1 tablet at noon.","pain occurs up to 4 times a day"],
 ["If vomiting at most 3 times a day, take 1 tablet at noon.","vomiting at most 3 times a day"],
 ["Take 1 tablet every 6 hours if vomiting at most 3 times a day.","vomiting at most 3 times a day"],
 ["Take 1 tablet every 6 hours if vomiting at most 3 episodes a day.","vomiting at most 3 episodes a day"],
 ["Take 1 tablet PRN for vomiting at most 3 times in the past 24 hours.","vomiting at most 3 times in the past 24 hours"],
 ["Take 1 tablet daily as needed for vomiting more than 3 times a day.","vomiting more than 3 times a day"]
])("preserves real local observation rather than turning it into a drug cap: %s",(s,reason)=>each(s,w=>{
 const m=row(w);expect(m.amounts?.[0].quantity?.value).toBe(1);expect(m.syntax?.prn?.reason?.text).toBe(reason);expect(m.schedule?.recurrence?.occurrenceCap).toBeUndefined();expect(m.schedule?.recurrence?.countMax).toBeUndefined();
}));
