import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const orderedAt="2027-01-04T00:00:00Z",env={from:orderedAt,orderedAt,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:40};
const ctx=(s:string)=>{const tokens=tokenize(s,{});return {state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]};};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
const performed=[
 {text:"Take 1 tablet now, then repeat every 6 hours for 2 doses.",count:2,eye:false},
 {text:"กิน 1 เม็ดทันที, กินซ้ำ ทุก 6 ชั่วโมง จำนวน 3 ครั้ง",count:3,eye:false},
 {text:"Instill 1 drop in the right eye now; then repeat every 6 hours for 2 doses.",count:2,eye:true}
];
it.each(performed)("the actual repeated occurrence uses the original quantity and recipient, and its OWN schedule: $text",({text,count,eye})=>{
 const parsed=parseSig(text);const q=recognize(ctx(text)).best(completedUtterance)!.value;
 const [base,repeated]=q.members;expect(repeated.administration!.owner).not.toBe(base.administration!.owner);
 expect(repeated.administration!.quantity).toBe(base.administration!.quantity);
 expect(repeated.synsem.valence.temporal?.constraints?.every(x=>x.owner===repeated.administration!.owner)).toBe(true);
 function check(w:ReturnType<typeof wires>[number]){const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  if(eye)for(const a of rows)expect(a.target?.coding?.[0]?.code).toBe("1290032005");
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(1+count);
  expect(nextDueDoses(w,env).map(Date.parse)).toEqual(Array.from({length:count+1},(_,i)=>Date.parse(orderedAt)+i*6*3600000));}
 for(const w of wires(parsed)){check(w);for(const locale of ["en","th"] as const){const cold=parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale});
  expect(cold.meta.leftoverText).toBeFalsy();for(const z of wires(cold))check(z);}}
});
it.each([["up to 3 doses","amount"],["at noon","time"]] as const)("a bare repeat %s remains an instruction, not a new daily dose",(modifier,role)=>{
 const p=parseSig("Take 1 tablet now then repeat "+modifier+".");
 function check(w:ReturnType<typeof wires>[number]){const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const frame=a.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate?.lemma==="repeat");
  expect(frame?.args.some(v=>v.role===role&&(role==="time"?v.normalized==="NOON":v.quantity?.unit==="dose"&&v.quantity.comparator==="<="))).toBe(true);
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(1);
  expect(nextDueDoses(w,env).map(Date.parse)).toEqual([Date.parse(orderedAt)]);}
 for(const w of wires(p)){check(w);for(const locale of ["en","th"] as const){const cold=parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale});
  expect(cold.meta.leftoverText).toBeFalsy();for(const z of wires(cold))check(z);}}
});
it("only the actual last unconditional participant can bind the elided regimen, not an earlier independent stronger dose, a care, or a choice",()=>{
 const s="Take 3 tablets daily. Take 1 tablet now then repeat every 6 hours for 2 doses.";
 const source=recognize(ctx(s)).best(completedUtterance)!.value;
 expect(source.members.map(m=>m.administration!.quantity.value)).toEqual([3,1,1]);
 expect(source.members[2].administration!.quantity).toBe(source.members[1].administration!.quantity);
 for(const w of wires(parseSig(s)))expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(24);
 for(const text of ["Wash hands. Repeat every 6 hours for 2 doses.","Do not take 3 tablets. Repeat every 6 hours for 2 doses.",
   "Take 1 tablet now then repeat 2 blood tests every 6 hours.","(Take 2 tablets at noon or take 3 tablets at bedtime) then repeat every 6 hours for 2 doses."]){
  const r=recognize(ctx(text)).best(completedUtterance)?.value;expect(r?.links.some(l=>l.repeatedAdministration)).toBeFalsy();}
});
it("packs an anchored chain, recording a new local repeat owner without carrying prior alternatives or measuring copied histories",()=>{
 const work:number[]=[];for(const n of [2,4,8,16,32]){const s="Take 1 tablet now"+"; then repeat every 6 hours for 2 doses".repeat(n);
  const p=recognize(ctx(s)),value=p.best(completedUtterance)!.value,m=value.members;
  expect(m).toHaveLength(n+1);expect(new Set(m.map(x=>x.administration!.owner)).size).toBe(n+1);
  expect(new Set(m.map(x=>x.administration!.quantity)).size).toBe(1);work.push(p.metrics.binaryAttempts);}
 for(let i=1;i<work.length;i++)expect(work[i]).toBeLessThan(2.6*work[i-1]);});
