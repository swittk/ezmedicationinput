import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,nextDueDoses,calculateTotalUnits} from "../../src";
const anchor="2027-01-04T00:00:00Z",base={from:anchor,orderedAt:anchor,timeZone:"UTC",eventClock:{WAKE:"06:30",HS:"22:00",NOON:"12:00"},durationValue:1,durationUnit:"d" as const};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
function check(w:ReturnType<typeof wires>[number],n:number,h:number,extra:boolean){
 const d=JSON.parse(JSON.stringify(w)),members=importCanonicalCourse(d).stages.flatMap(s=>s.administrations);
 const windows=members.filter(m=>m.schedule?.recurrence?.eventWindow);
 expect(windows).toHaveLength(1);const r=windows[0].schedule!.recurrence!;
 expect(r.eventWindow).toEqual({start:"WAKE",end:"HS"});expect(r.anchors??[]).toHaveLength(0);
 expect(calculateTotalUnits({...base,dosage:d}).totalUnits).toBe(n+(extra?2:0));
 const times=Array.from({length:n},(_,i)=>String(6+i*h).padStart(2,"0")+":30");
 if(extra)times.push("12:00");times.sort();
 expect(nextDueDoses(d,{...base,limit:times.length}).map(x=>x.slice(11,16))).toEqual(times);
}
it.each([
 ["Instill 1 drop in right eye every 2 hours while awake","en",8,2,false],
 ["Take 1 tablet every 4 hours while awake","en",4,4,false],
 ["กิน 1 เม็ด ทุก 4 ชั่วโมง ขณะตื่น","th",4,4,false],
 ["Take 1 tablet only while awake every 4 hours. Take 2 tablets at noon.","en",4,4,true],
] as const)("restricts the original interval to its actual window, never a Wake dose: %s",(s,locale,n,h,extra)=>{
 const p=parseSig(s,{locale});for(const w of wires(p)){
  check(w,n,h,extra);for(const lang of ["en","th"]as const){
   const label=formatSig(w,"long",{locale:lang,realizationMode:"normalized"});
   expect(label).toContain(lang==="en"?"while awake":"ขณะตื่น");
   for(const q of wires(parseSig(label,{locale:lang})))check(q,n,h,extra);
  }
 }
});
it("does not mint a frequency from the window or confuse a punctual Wake or a signed neighbor with a window",()=>{
 for(const [source,doses] of [["Take 1 tablet on waking.",1],["Take 1 tablet at noon.",1],["Do not take 1 tablet every 4 hours while awake. Take 2 tablets at noon.",2]]as const){
  for(const q of wires(parseSig(source)))expect(calculateTotalUnits({...base,dosage:q}).totalUnits).toBe(doses);
 }
 for(const source of ["while awake","Take 1 tablet at 02:00 while awake","every 4 hours while awake"]){
  const p=parseSig(source);expect(p.meta.canonical.course.stages.flatMap(s=>s.administrations).filter(x=>x.schedule?.recurrence?.eventWindow)).toHaveLength(0);
 }
});

it("uses the authored first event of a recurring daily window once, from the configured patient's clocks",()=>{
 const source="Take 1 tablet on waking, then 1 tablet every 4 hours while awake.";
 const same=(w:ReturnType<typeof wires>[number])=>{
  check(w,4,4,false);
  expect(calculateTotalUnits({...base,durationValue:21,dosage:w}).totalUnits).toBe(84);
  const other={...base,eventClock:{WAKE:"09:15",HS:"18:00"}};
  expect(nextDueDoses(w,{...other,limit:3}).map(x=>x.slice(11,16))).toEqual(["09:15","13:15","17:15"]);
  expect(calculateTotalUnits({...other,durationValue:7,dosage:w}).totalUnits).toBe(21);
 };
 const p=parseSig(source);
 for(const w of wires(p)){
  same(w);
  for(const locale of ["en","th"] as const){const cold=parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale});
   expect(cold.meta.leftoverText).toBeFalsy();for(const f of wires(cold))same(f);}
 }
});
it.each([
 ["Take 2 tablets on waking, then 1 tablet every 4 hours while awake.",2,"WAKE"],
 ["Take 1 tablet on waking; take 1 tablet every 4 hours while awake.",1,"WAKE"],
 ["Take 1 tablet on waking, then take 1 tablet every 4 hours while awake.",1,"WAKE"],
 ["Take 1 tablet at bedtime, then 1 tablet every 4 hours while awake.",1,"HS"],
 ["Take 1 tablet at noon, then 1 tablet every 4 hours while awake.",1,"NOON"],
] as const)("does not identify a different amount, governor or first Event with the start of a window: %s",(s,initial,event)=>{
 for(const w of wires(parseSig(s))){const rows=importCanonicalCourse(w!).stages.flatMap(st=>st.administrations);
  expect(rows.filter(a=>a.schedule?.recurrence?.anchors?.includes(event)).map(a=>a.amounts[0].quantity?.value)).toEqual([initial]);
  expect(rows.filter(a=>a.schedule?.recurrence?.eventWindow).map(a=>a.amounts[0].quantity?.value)).toEqual([1]);}
});
