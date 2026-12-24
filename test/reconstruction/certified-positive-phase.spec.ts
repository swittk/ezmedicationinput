import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
import {recognize} from "../../src/composition/runtime-registry";
import {chartFor} from "./original-runtime-chart";
import {positiveLocalTerm,completedUtterance} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const env={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:30};
const d=(day:number,hour:number)=>Date.UTC(2027,0,day,hour);
const days=(from:number,to:number,hour:number)=>Array.from({length:to-from},(_,i)=>d(i+from,hour));
const sorted=(ns:number[])=>ns.sort((a,b)=>a-b);
const examples=[
 {s:"Take 1 tablet daily for 2 days, then take 2 tablets daily.",total:12,due:days(4,11,9)},
 {s:"Take 1 tablet daily for 2 days. Then take 2 tablets daily for 2 days; then take 3 tablets daily.",total:15,due:days(4,11,9)},
 {s:"Take 1 tablet every 8 hours for 3 doses; then take 2 tablets daily.",total:15,due:[d(4,0),d(4,8),d(4,16),...days(5,11,9)]},
 {s:"Take 1 tablet for up to 3 doses, then take 2 tablets daily.",total:3,due:[]},
 {s:"Take 1 tablet at 08:00 then take 2 tablets at 20:00.",total:21,due:sorted([...days(4,11,8),...days(4,11,20)])},
 {s:"Take 1 tablet at 20:00 then take 2 tablets at 08:00.",total:13,due:[d(4,20),...days(5,11,8)]},
 {s:"Take 1 tablet at noon then take 2 tablets at bedtime.",total:21,due:sorted([...days(4,11,12),...days(4,11,22)])},
 {s:"Take 1 tablet at 08:00 for 2 days then take 2 tablets at 20:00.",total:12,due:[d(4,8),d(5,8),...days(6,11,20)]}
];
const ctx=(s:string)=>{const tokens=tokenize(s,{});return {state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]};};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
const inWeek=(ts:string[])=>ts.map(Date.parse).filter(t=>t<d(11,0));
it.each(examples)("chooses real point order vs successive course on each original and regenerated EN/TH carrier: $s",ex=>{
 const p=parseSig(ex.s);expect(p.meta.leftoverText).toBeFalsy();
 const check=(w:ReturnType<typeof wires>[number])=>{expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(ex.total);
  expect(inWeek(nextDueDoses(w,env))).toEqual(ex.due);};
 for(const w of wires(p)){check(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
  const cold=parseSig(label,{locale});expect(cold.meta.leftoverText).toBeFalsy();for(const detached of wires(cold))check(detached);}}
});
it("never selects an operand out of a sealed treatment alternative to become the required successor",()=>{
 const p=parseSig("Take 1 tablet daily for 2 days then (take 2 tablets at noon or take 3 tablets at bedtime).");
 for(const w of wires(p)){
  const choices=importCanonicalCourse(w).stages.flatMap(st=>st.administrations).filter(a=>a.choice);
  expect(choices).toHaveLength(2);expect(choices[0].choice!.branchId).not.toBe(choices[1].choice!.branchId);
  for(const a of choices){const choice=a.choice!,amount=a.amounts[0].quantity.value;
   const opt={...env,alternativeChoices:{[choice.groupId]:choice.branchId}};
   expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(amount===2?12:17);
   expect(inWeek(nextDueDoses(w,opt))).toEqual([d(4,9),d(5,9),...days(6,11,amount===2?12:22)]);
  }
 }
});
it("keeps an independent regimen on its own track whether it precedes or follows a true phase",()=>{
 for(const [s,total] of [
  ["Wash hands. Take 1 tablet daily for 2 days; then take 2 tablets daily.",12],
  ["Take 1 tablet daily for 2 days; then take 2 tablets daily. Take 3 tablets at noon.",33]
 ] as const){const p=parseSig(s);expect(p.meta.leftoverText).toBeFalsy();for(const w of wires(p))expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(total);}
});
it("requires a genuinely closed positive medical participant rather than a clock, signed head or care step",()=>{
 const chart=chartFor([positiveLocalTerm]);
 for(const s of ["Wash hands","Do not take 3 tablets","at 08:00","3 tablets","unknown instruction"])
  expect(chart(ctx(s)).best(positiveLocalTerm)).toBeUndefined();
 expect(chart(ctx("Take 1 tablet daily for 2 days")).best(positiveLocalTerm)).toBeDefined();
});
it("packs the anchored positive successor spine without reopening the complete previous course",()=>{
 const seen:number[]=[];for(const n of [2,4,8,16,32]){const source=Array.from({length:n},(_,i)=>"Take "+(i+1)+" tablets daily for 2 days").join("; then ");
  const c=recognize(ctx(source)),p=c.best(completedUtterance)!.value;
  expect(p.members.map(m=>m.phase??0)).toEqual(Array.from({length:n},(_,i)=>i));
  expect(p.members.map(m=>m.administration!.quantity.value)).toEqual(Array.from({length:n},(_,i)=>i+1));seen.push(c.metrics.binaryAttempts);}
 for(let i=1;i<seen.length;i++)expect(seen[i]).toBeLessThan(seen[i-1]*2.6);
});
