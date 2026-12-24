import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const origin="2027-01-04T00:00:00Z", q={orderedAt:origin,from:origin,timeZone:"UTC",durationValue:14,durationUnit:"d" as const,limit:14};
function wires(s:string,l?:"en"|"th"){const p=parseSig(s,{locale:l});expect(p.meta.leftoverText,s).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>JSON.parse(JSON.stringify(v)));}
function check(s:string,days:readonly number[],total:number|"provisional",clock="12:00"){
 function assert(w:ReturnType<typeof wires>[number],source:string){const c=importCanonicalCourse(w),all=c.stages.flatMap(st=>st.administrations);
  expect(all.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).some(a=>a.predicate.lemma==="withhold-administration"&&a.args.some(v=>v.normalized==="treatment-day-window")),source).toBe(true);
  expect(nextDueDoses(w,q).map(t=>t.slice(0,16)),source).toEqual(days.map(d=>"2027-01-"+String(d).padStart(2,"0")+"T"+clock));
  if(total==="provisional"){expect(all.some(a=>a.amounts?.some(x=>x.quantity?.value===1)&&!!a.provisionalSchedule),source).toBe(true);expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));}
  else expect(calculateTotalUnits({...q,dosage:w}).totalUnits,source).toBe(total);
 }
 for(const w of wires(s)){assert(w,s);for(const l of ["en","th"] as const){const label=formatSig(w,"long",{locale:l,realizationMode:"normalized"});for(const v of wires(label,l))assert(v,label);}}
}
it.each(["No doses on days 1–7.","งดยาในวันที่ 1–7."])("a signed treatment interval by itself administers nothing: %s",s=>check(s,[],0));
it.each(["Take 1 tablet at noon for 5 days. No doses on days 1–2.","No doses on days 1–2. Take 1 tablet at noon for 5 days.","งดยาในวันที่ 1–2. กิน 1 เม็ด ตอนเที่ยง เป็นเวลา 5 วัน."])("clips the correct end and retains the actual warning: %s",s=>check(s,[6,7,8],3));
it("clips a suffix without inventing positive visits during the hold",()=>check("Take 1 tablet at noon for 5 days. No doses on days 4–9.",[4,5,6],3));
it("a disjoint restriction does not replace a narrower authored duration",()=>check("Take 1 tablet at noon on days 8–12 for 1 day. No doses on days 1–7.",[11],1));
it("a hold outside the original immediate occurrence leaves Now on its real day",()=>check("No doses on days 3–5. Take 1 tablet now.",[4],1,"00:00"));
it.each(["No doses on days 1–8. Take 1 tablet at noon for 5 days.","No doses on days 1–2. Take 1 tablet now.","No doses on days 1–2. Take 1 tablet every 2 days for 5 days.","Take 1 tablet at noon for 5 days. No doses on days 2–3."])("keeps an unrepresentable positive-plus-inhibitor as authored, never as a deferred mandatory dose: %s",s=>check(s,[],"provisional"));
