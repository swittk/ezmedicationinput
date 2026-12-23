import {expect,it} from "vitest";
import {lintSig,parseSig,formatSig,importCanonicalCourse,nextDueDoses,calculateTotalUnits,toFhirR5Dosages} from "../../src";
import type {SelectedSourceText,ParseBatchSegmentMeta} from "../../src/types";
const clocks=["08:00","12:00","20:00"], from="2027-01-04T00:00:00Z";
function exact(src:string,view:SelectedSourceText,clock:string){
 const parts=view.fragments??[view];
 for(const p of parts)expect(src.slice(p.start,p.end)).toBe(p.text);
 expect(parts.map(p=>p.text).join(" … ")).toBe(view.text);
 expect(clocks.filter(t=>view.text.includes(t))).toEqual([clock]);
}
it.each(["Take  1 tablet at 08:00 or at 12:00 or at 20:00.","At 08:00 or at 12:00 or at 20:00 take  1 tablet.","กิน 1 เม็ด เวลา 08:00 หรือเวลา 12:00 หรือเวลา 20:00."])("reports authored fragments, not the other arms, on public and lint source views: %s",input=>{
 const p=parseSig(input);expect(p.input).toBe(input);
 const members=p.meta.canonical.course.stages.flatMap(s=>s.administrations);
 expect(members).toHaveLength(3);
 for(let i=0;i<3;i++){
  const c=p.meta.canonical.clauses[i],s:ParseBatchSegmentMeta=p.meta.segments[i];
  exact(input,c.raw,clocks[i]);exact(input,{...s.range,text:s.text,fragments:s.fragments},clocks[i]);
  expect(c.rawText).toBe(s.text);expect(members[i].syntax?.raw).toEqual(c.raw);
  if(s.fragments)expect(c.sourceProjectionVerified).toBe(false);
 }
 expect(lintSig(input).meta.segments).toEqual(p.meta.segments);
 const formats=[p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
 for(const w of formats){
  const detached=JSON.parse(JSON.stringify(w)),ms=importCanonicalCourse(detached).stages.flatMap(s=>s.administrations);
  for(const [i,m] of ms.entries()){const opt={timeZone:"UTC",from,orderedAt:from,durationValue:2,durationUnit:"d" as const,limit:2,alternativeChoices:{[m.choice!.groupId]:m.choice!.branchId}};
   expect(calculateTotalUnits({...opt,dosage:detached}).totalUnits).toBe(2);
   expect(nextDueDoses(detached,opt).map(d=>new Date(d).toISOString().slice(11,16))).toEqual([clocks[i],clocks[i]]);}
  for(const locale of ["en","th"] as const){const normalized=formatSig(detached,"long",{locale,realizationMode:"normalized"});
   expect(normalized).not.toContain("…");expect(parseSig(normalized,{locale}).meta.canonical.course.stages.flatMap(s=>s.administrations.map(a=>a.schedule?.recurrence?.clocks?.[0]?.slice(0,5)))).toEqual(clocks);
  }
 }
});
it("retains the independent next dose and full original, not a discontinuous segment supplied as an executable sentence",()=>{
 const input="Take 1 tablet at 08:00 or at 20:00. Take 2 tablets at noon.",p=parseSig(input),s=p.meta.segments;
 expect(s[1].fragments?.map(v=>v.text)).toEqual(["Take 1 tablet","at 20:00"]);expect(s[2].text).toBe("Take 2 tablets at noon");
 expect(s[2].fragments).toBeUndefined();expect(p.input).toBe(input);
});
it("emits only selected text per branch at scale in both original orders",()=>{
 const points=Array.from({length:32},(_,n)=>"08:"+String(n).padStart(2,"0"));
 for(const seq of [true,false]){const dose="Take 1 tablet",positions=points.map(p=>"at "+p).join(" or "),s=(seq?dose+" "+positions:positions+" "+dose)+".",p=parseSig(s);
  for(const [i,m] of p.meta.segments.entries()){
   expect(points.filter(v=>m.text.includes(v))).toEqual([points[i]]);expect(m.text.length).toBeLessThanOrEqual(dose.length+3+("at "+points[i]).length);
  }
  expect(p.meta.segments).toHaveLength(points.length);
 }
});
