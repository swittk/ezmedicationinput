import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDosesDetailed,calculateTotalUnits} from "../../src";
const start="2027-01-04T00:00:00Z";const env={orderedAt:start,from:start,timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:8,
 eventClock:{CM:"08:15",CD:"12:45",CV:"19:10",EVE:"17:42"},mealOffsets:{ACM:-25,ACD:-17,ACV:-15,PCM:20,PCD:16,PCV:40}};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));
function verify(s:string,codes:string[],times:string[],choice=false){
 function check(w:ReturnType<typeof wires>[number]){const all=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
  expect(all.flatMap(m=>m.schedule?.recurrence?.anchors??[])).toEqual(codes);
  if(choice)expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow();
  for(const [i,m] of all.entries()){const ch=m.choice,q=ch?{...env,alternativeChoices:{[ch.groupId]:ch.branchId}}:env;
   expect(!!ch).toBe(choice);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(2*(choice?1:times.length));
   const expected=choice?[times[i]]:times;
   expect(nextDueDosesDetailed(w,q).slice(0,expected.length).map(d=>d.time.slice(11,16))).toEqual(expected);}
 }
 const p=parseSig(s);expect(p.meta.leftoverText).toBeFalsy();for(const w of wires(p)){check(w);
  for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),q=parseSig(label,{locale});
   expect(q.meta.leftoverText,label).toBeFalsy();for(const cold of wires(q))check(cold);}}
}
it.each(["Take 1 tablet before breakfast and dinner","รับประทาน 1 เม็ด ก่อนอาหารเช้าและเย็น"])("one original Before governs both meal nouns, not a guessed evening visit: %s",s=>verify(s,["ACM","ACV"],["07:50","18:55"]));
it("a scoped After travels across an actual disjunction, but only the chosen branch executes",()=>verify("Take 1 tablet after breakfast or dinner",["PCM","PCV"],["08:35","19:50"],true));
it("a new explicit governor owns its following terms",()=>verify("Take 1 tablet before breakfast and after lunch and dinner",["ACM","PCD","PCV"],["07:50","13:01","19:50"]));
it.each(["Take 1 tablet before breakfast and in the evening","Take 1 tablet before breakfast and evening"])("a separate daypart is not an elided meal without a real meal head: %s",s=>verify(s,["ACM","EVE"],["07:50","17:42"]));

it.each(["กินยาครั้งละ 1 เม็ด วันละ 2 ครั้ง เช้าเย็น หลังอาหาร","กิน 1 เม็ด เช้าเย็น หลังอาหาร",
 "Take 1 tablet morning evening after meals"])("one genuine After qualifies the selected daypart list: %s",s=>verify(s,["PCM","PCV"],["08:35","19:50"]));
it("one genuine Before qualifies only the authored dayparts",()=>verify("กิน 1 เม็ด เช้าเย็น ก่อนอาหาร",["ACM","ACV"],["07:50","18:55"]));
