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
