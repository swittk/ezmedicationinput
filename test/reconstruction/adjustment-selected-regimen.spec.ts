import {it,expect} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,toFhirR5Dosages,nextDueDosesDetailed,importCanonicalCourse} from "../../src";
const date="2027-01-04T00:00:00Z",e={from:date,orderedAt:date,timeZone:"UTC",limit:14,durationValue:7,durationUnit:"d" as const};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function verify(s:string,expected:readonly string[],count:number,pending?:boolean){
 const check=(w:any)=>{const visits=nextDueDosesDetailed(w,e).map(v=>v.time.slice(8,16)+":"+v.administration.amounts?.[0]?.quantity?.value);
  expect(visits).toEqual(expected);expect(calculateTotalUnits({...e,dosage:w}).totalUnits).toBe(count);};
 const p=parseSig(s);pending?expect(p.meta.leftoverText).toMatch(/increase to/i):expect(p.meta.leftoverText).toBeFalsy();
 for(const w of wires(p)){check(w);for(const locale of ["en","th"] as const){
  const text=formatSig(w,"long",{locale,realizationMode:"normalized"}),q=parseSig(text,{locale});if(!pending)expect(q.meta.leftoverText,text).toBeFalsy();
  for(const c of wires(q))check(c);
 }}
}
const base="Take 1 tablet at 08:00 daily for 2 days then ",first=["04T08:00:1","05T08:00:1"],add=[...first,"06T08:00:1","06T15:00:2","07T08:00:1","07T15:00:2"];
it("adds a separately authored positive visit without dropping the preceding daily position",()=>verify(base+"add 2 tablets at 15:00 daily for 2 days",add,8));
it("an ordinary conjunction inside the positive successor stays in that stage",()=>verify(base+"take 1 tablet at 08:00 daily for 2 days and take 2 tablets at 15:00 daily for 2 days",add,8));
it("a selected replacement has its own written amount, not an addition",()=>verify(base+"increase to 2 tablets at 08:00 daily for 2 days",[...first,"06T08:00:2","07T08:00:2"],6));
it("new phase length supersedes the old one on both unchanged and added visits",()=>verify("Take 1 tablet at 08:00 daily for 3 days then add 2 tablets at 15:00 daily for 1 day",[...first,"06T08:00:1","07T08:00:1","07T15:00:2"],6));
it("an unfilled resultative is explicitly retained, never guessed from the prior amount",()=>verify(base+"increase to",first,2,true));
it.each(["Do not increase to 2 tablets at noon","Add 2 mL water","Take 1 tablet as needed for pain then increase to 2 tablets at noon"])("unrelated, negated and nonunique prerequisites cannot lend a new exposure: %s",s=>{
 const p=parseSig(s);for(const w of wires(p))expect(nextDueDosesDetailed(w,e).some(v=>v.administration.amounts?.[0]?.quantity?.value===2)).toBe(false);
});
