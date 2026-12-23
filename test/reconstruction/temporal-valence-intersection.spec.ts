import {expect,it} from "vitest";
import {install,families} from "../../src/composition/registry";
import {timedMeasuredMemberPort} from "../../src/composition/grammar/temporal/certified";
import {standingTime} from "../../src/composition/grammar/temporal/intersection";
import {parseSig,formatSig,toFhirR5Dosages,calculateTotalUnits,nextDueDoses,importCanonicalCourse} from "../../src";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const run=install(families,[standingTime,timedMeasuredMemberPort]);
function chart(s:string){const tokens=tokenize(s,{});return run({state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]});}
const env={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:8,durationUnit:"d" as const,limit:2};
const orders=[
 "on Monday at 08:00 daily","on Monday daily at 08:00","at 08:00 on Monday daily","at 08:00 daily on Monday","daily at 08:00 on Monday","daily on Monday at 08:00"];
it.each(orders)("a single conjunction of independent dimension constraints is bracket-independent: %s",s=>{
 for(const raw of ["Take 2 tablets "+s,s+" take 2 tablets"]){
  const m=chart(raw).best(timedMeasuredMemberPort)!.value;
  expect(m.synsem.head.schedule).toMatchObject({dayOfWeek:["mon"],timeOfDay:["08:00:00"],period:1,periodUnit:"d"});
  const c=m.synsem.valence.temporal!.constraints!;
  expect(c).toHaveLength(3);expect(c.every(d=>d.owner===m.administration!.owner)).toBe(true);
  expect(c.map(d=>raw.slice(d.sourceRange!.start,d.sourceRange!.end).toLowerCase()).sort()).toEqual(["at 08:00","daily","on monday"]);
  const p=parseSig(raw);
  for(const wire of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
   const d=JSON.parse(JSON.stringify(wire));
   const check=(x:any)=>{expect(calculateTotalUnits({...env,dosage:x}).totalUnits).toBe(4);
     expect(nextDueDoses(x,env)).toEqual(["2027-01-04T08:00:00+00:00","2027-01-11T08:00:00+00:00"]);};
   check(d);for(const locale of ["en","th"] as const){const q=parseSig(formatSig(d,"long",{locale,realizationMode:"normalized"}),{locale});
    expect(q.meta.leftoverText).toBeFalsy();check(q.fhirNext);}
  }
 }
});
it.each(["08:00 20:00","Monday Tuesday","daily q8h","before breakfast at 20:00","on Monday at noon on Tuesday","q8h at noon q6h"])
 ("duplicate or uncoordinated constraints cannot overwrite an occupied slot: %s",s=>expect(chart(s).best(standingTime)).toBeUndefined());
it("a true independent second dose never borrows a previous calendar, quantity or position",()=>{
 const p=parseSig("Take 2 tablets Monday at noon. Take 3 tablets Tuesday at 20:00");
 const a=importCanonicalCourse(p.fhirNext).stages.flatMap(s=>s.administrations);expect(a.map(m=>m.amounts?.[0].quantity.value)).toEqual([2,3]);
 expect(nextDueDoses(p.fhirNext,env)).toEqual(["2027-01-04T12:00:00+00:00","2027-01-05T20:00:00+00:00"]);
});
