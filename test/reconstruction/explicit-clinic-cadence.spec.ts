import {expect,it} from "vitest";
import {formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const from="2027-01-04T00:00:00Z";
const query={from,orderedAt:from,timeZone:"UTC",limit:4,frequencyDefaults:{
 byCode:{BID:["07:15","19:45"],QD:["11:33"],TID:["08:11","13:12","21:13"],QID:["07:19","11:29","16:39","21:49"]},
 byFrequency:{"freq:1/d":["10:22"],"freq:2/d":["08:23","17:17"],"freq:3/d":["09:01","14:02","20:03"],"freq:4/d":["06:04","11:05","17:06","23:07"]}}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
it.each([
 ["BID","BID",2,"07:15,19:45"],["twice daily",undefined,2,"08:23,17:17"],["QD","QD",1,"11:33"],["once daily",undefined,1,"10:22"],
 ["TID","TID",3,"08:11,13:12,21:13"],["three times daily",undefined,3,"09:01,14:02,20:03"],
 ["QID","QID",4,"07:19,11:29,16:39,21:49"],["four times daily",undefined,4,"06:04,11:05,17:06,23:07"]
] as const)("retains the actual original code or numeric clinic clock key: %s",(text,code,count,times)=>{
 const verify=(w:ReturnType<typeof wires>[number])=>{
  const [m]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(m.schedule?.recurrence).toMatchObject({frequency:count,period:1,periodUnit:"d"});expect(m.schedule?.code?.coding?.[0]?.code).toBe(code);
  expect(nextDueDoses(w,query).filter(x=>x.startsWith("2027-01-04")).map(x=>x.slice(11,16)).join(",")).toBe(times);
 };
 for(const w of wires(parseSig("Take 1 tablet "+text))){verify(w);for(const locale of ["en","th"] as const){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(code&&code!=="QD"){expect(label).toContain("("+code+")");expect(label.length).toBeGreaterThan(code.length+15);}
  if(code==="QD")expect(label).not.toContain("QD");for(const fresh of wires(parseSig(label,{locale})))verify(fresh);
 }}
});
it("does not treat a mismatched, missing or cross-instruction annotation as one selected regimen",()=>{
 for(const s of ["twice daily (TID)","twice weekly (BID)","twice daily (Take 2 tablets BID)"]){
  const m=parseSig("Take 1 tablet "+s).meta.canonical.course!.stages.flatMap(v=>v.administrations);
  expect(m.some(a=>a.amounts?.[0]?.quantity?.value===1&&a.schedule?.code?.coding?.some(c=>c.code==="TID"||c.code==="BID"))).toBe(false);
 }
});
it("retains the live repeat, not a stale standard code or a foreign same-spelled code",()=>{
 const p=parseSig("Take 1 tablet BID"),changed=JSON.parse(JSON.stringify(p.fhir));
 changed[0].timing.repeat.frequency=3;
 for(const l of ["en","th"] as const){
  const label=formatSig(changed,"long",{locale:l,realizationMode:"normalized"});expect(label).not.toContain("(BID)");expect(label).toContain(l==="en"?"Timing requires review":"ต้องตรวจสอบช่วงเวลา");expect(()=>nextDueDoses(changed,query)).toThrowError(expect.objectContaining({code:"timing-code-repeat-conflict"}));
 }
 const other=JSON.parse(JSON.stringify(p.fhir));other[0].timing.code={coding:[{system:"urn:test:local",code:"BID",display:"clinic visit"}]};
 expect(formatSig(other,"long",{locale:"en",realizationMode:"normalized"})).not.toContain("(BID)");
});

const alternateQuery={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T01:37:00Z",timeZone:"UTC",limit:3,frequencyDefaults:{byCode:{QOD:["09:14"]}}};
it.each([
 ["Take 1 tablet every other day","en",undefined,"01:37"],
 ["Take 1 tablet Q2D","en",undefined,"01:37"],
 ["รับประทาน 1 เม็ด ทุก 2 วัน","th",undefined,"01:37"],
 ["Take 1 tablet QOD","en","QOD","09:14"],
 ["รับประทาน 1 เม็ด วันเว้นวัน","th","QOD","09:14"],
 ["Take 1 tablet QOD at 10:23","en","QOD","10:23"],
 ["Take 1 tablet QOD in the morning","en","QOD","08:00"],
 ["Take 1 tablet every other morning","en",undefined,"08:00"]
] as const)("keeps an original alternate-day key separate from a numeric interval and explicit positions: %s",(s,language,code,clock)=>{
 const original=parseSig(s,{locale:language}),actual=original.meta.canonical.course!.stages[0].administrations[0].schedule!,identity=actual.code?.coding?.[0];
 expect(identity?.code).toBe(code);
 const verify=(w:ReturnType<typeof wires>[number])=>{
  const m=importCanonicalCourse(w).stages[0].administrations[0],r=m.schedule?.recurrence;
  expect(r).toMatchObject({period:2,periodUnit:"d"});
  expect(m.schedule?.code?.coding?.[0]?.system).toBe(identity?.system);
  expect(m.schedule?.code?.coding?.[0]?.code).toBe(code);expect(r?.clocks).toEqual(actual.recurrence?.clocks);expect(r?.anchors).toEqual(actual.recurrence?.anchors);
  expect(nextDueDoses(w,alternateQuery).map(x=>x.slice(0,16))).toEqual(["04","06","08"].map(day=>"2027-01-"+day+"T"+clock));
 };
 for(const w of wires(original)){verify(w);for(const locale of ["en","th"] as const){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const fresh of wires(parseSig(label,{locale})))verify(fresh);
 }}
});
it("does not turn a foreign same-spelled QOD coding into a registered key, or accept mismatched corroboration",()=>{
 const p=parseSig("Take 1 tablet QOD"),wire=JSON.parse(JSON.stringify(p.fhir));wire[0].timing.code={coding:[{system:"urn:clinic:local",code:"QOD",display:"Alternate clinic round"}]};
 for(const locale of ["en","th"] as const)expect(formatSig(wire,"long",{locale,realizationMode:"normalized"})).not.toContain("(QOD)");
 const edited=JSON.parse(JSON.stringify(p.fhir));edited[0].timing.repeat.period=3;
 for(const locale of ["en","th"] as const){const label=formatSig(edited,"long",{locale,realizationMode:"normalized"});expect(label).not.toContain("(QOD)");expect(parseSig(label,{locale}).fhir[0].timing?.repeat?.period).toBe(3);}
 for(const s of ["twice daily (QOD)","every other day (BID)","every other day (Take 3 tablets QOD)"]){
  const rows=parseSig("Take 1 tablet "+s).meta.canonical.course!.stages.flatMap(s=>s.administrations);
  expect(rows.some(m=>m.amounts?.[0]?.quantity?.value===1&&m.schedule?.code?.coding?.some(c=>c.code==="QOD"||c.code==="BID"))).toBe(false);
 }
});
