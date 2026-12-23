import {it,expect} from "vitest";
import {EN_EVENT_POSITION_TERMS,TH_EVENT_POSITION_TERMS} from "../../src/locales/event-terms";
import {parseSig,importCanonicalCourse,formatSig,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
import {install,families} from "../../src/composition/registry";
import {timedMeasuredMemberPort} from "../../src/composition/grammar/temporal/certified";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const chart=install(families,[timedMeasuredMemberPort]);
function selected(s:string){const tokens=tokenize(s,{});return chart({state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]}).best(timedMeasuredMemberPort)?.value;}
const env={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:4};
for(const [lang,table] of [["en",EN_EVENT_POSITION_TERMS],["th",TH_EVENT_POSITION_TERMS]] as const)for(const [code,surface] of Object.entries(table)){
 it("round-trips actual original "+lang+" "+code+" event position "+surface+" across all four wire meanings",()=>{
  const text=(lang==="en"?"Take 1 tablet ":"รับประทานครั้งละ 1 เม็ด ")+surface;
  const p=parseSig(text,{locale:lang});expect(p.meta.leftoverText).toBeFalsy();
  const check=(d:any)=>{
   const rows=importCanonicalCourse(d).stages.flatMap(s=>s.administrations);
   expect(rows.flatMap(r=>r.schedule?.recurrence?.anchors??[])).toEqual([code]);
   expect(rows.flatMap(r=>r.amounts?.map(a=>a.quantity.value)??[])).toEqual([1]);
  };
  for(const wire of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
    const detached=JSON.parse(JSON.stringify(wire));check(detached);
    for(const locale of ["en","th"] as const){const cold=parseSig(formatSig(detached,"long",{locale,realizationMode:"normalized"}),{locale});expect(cold.meta.leftoverText).toBeFalsy();check(cold.fhirNext);}
  }
 });
}
it.each([["Take 2 tablets before the noon meal","ACD","before"],["กิน 2 เม็ด หลังอาหารเช้า","PCM","after"],["Take 2 tablets with the evening meal","CV","with"],["รับประทานครั้งละ 2 เม็ด ก่อนนอน","HS","before"]] as const)("the selected event, original governor and 2 tablets pertain to the single administration: %s",(s,when,relationship)=>{
 const m=selected(s)!,c=m.synsem.valence.temporal!.constraints![0];expect(m.synsem.head.schedule?.when).toEqual([when]);
 expect(c.owner).toBe(m.administration!.owner);expect(c.argument?.relation).toBe(relationship);
 const d=parseSig(s).fhirNext;expect(calculateTotalUnits({...env,dosage:d}).totalUnits).toBe(4);expect(nextDueDoses(d,env)).toHaveLength(4);
});
it.each(["Take 1 tablet with sleep","Take 1 tablet before waking","Take 1 tablet after noon","Take 1 tablet after use","Do not take 3 tablets at noon","Wash the wound before meals"])("a wrong governing relation/procedure cannot become a positive standing time: %s",s=>expect(selected(s)).toBeUndefined());
