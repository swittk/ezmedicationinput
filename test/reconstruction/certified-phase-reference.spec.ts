import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
import {install,families} from "../../src/composition/registry";
import {completedUtterance,courseBody} from "../../src/composition/grammar/program/completion";
import {phaseReferenceGrammar} from "../../src/composition/grammar/temporal/phase-reference";
import {requireLexicalWork} from "../../src/composition/bounded";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const env={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:30};
const day=(d:number,h:number)=>Date.UTC(2027,0,d,h);
const range=(start:number,to:number,h:number)=>Array.from({length:to-start},(_,i)=>day(start+i,h));
const week=(times:string[])=>times.map(Date.parse).filter(t=>t<day(11,0));
const chart=install(families,[courseBody,completedUtterance]);function read(s:string){const tokens=tokenize(s,{});return chart({state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]});}
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
it.each([["the end of the previous phase",16,4,"previous-phase-end"],["the day after the previous phase",14,5,"previous-phase-next-day"]] as const)("the original %s scope retains actual completion vs next-day on all wires and fresh EN/TH", (label,total,first,anchor)=>{
 const text="treatment start: Take 1 tablet every 8 hours for 2 doses. "+label+": Take 2 tablets at noon.";
 const check=(w:ReturnType<typeof wires>[number])=>{
  const c=importCanonicalCourse(w);expect(c.stages.some(s=>s.start?.anchor===anchor)).toBe(true);
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(total);expect(week(nextDueDoses(w,env))).toEqual([day(4,0),day(4,8),...range(first,11,12)]);
 };
 const p=parseSig(text);expect(p.meta.leftoverText).toBeFalsy();
 for(const w of wires(p)){check(w);for(const locale of ["en","th"] as const){
  const own=formatSig(w,"long",{locale,realizationMode:"normalized"}),cold=parseSig(own,{locale});expect(cold.meta.leftoverText).toBeFalsy();for(const z of wires(cold))check(z);}}
 const term=read(text).best(completedUtterance)!.value;const last=term.members[1];
 const proof=last.synsem.valence.temporal!.constraints!.find(v=>v.value.phaseStartReference===anchor)!;
 expect(proof.owner).toBe(last.administration!.owner);expect(text.slice(proof.sourceRange.start,proof.sourceRange.end).toLowerCase()).toBe(label+":");
});
it("the same original relative reference accepts a genuine complete clinical group; all fresh wires preserve the right branch without fabricating the other",()=>{
 const s="Take 1 tablet daily for 2 days then (take 2 tablets at noon or take 3 tablets at bedtime).",p=parseSig(s);
 function check(w:ReturnType<typeof wires>[number]){const choices=importCanonicalCourse(w).stages.flatMap(st=>st.administrations).filter(a=>a.choice);
  expect(choices).toHaveLength(2);expect(choices[0].choice!.branchId).not.toBe(choices[1].choice!.branchId);
  for(const a of choices){const c=a.choice!,n=a.amounts[0].quantity.value,opt={...env,alternativeChoices:{[c.groupId]:c.branchId}};
   expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(n===2?12:17);expect(week(nextDueDoses(w,opt))).toEqual([day(4,9),day(5,9),...range(6,11,n===2?12:22)]);}}
 for(const w of wires(p)){check(w);for(const locale of ["en","th"] as const){
  const c=parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale});expect(c.meta.leftoverText).toBeFalsy();for(const x of wires(c))check(x);}}
});
it("requires an actual prior positive term: an explicit after-phase does not turn an earlier care, signed, or unknown phrase into a drug course",()=>{
 for(const s of ["After the previous phase: Take 2 tablets at noon","Wash hands. After the previous phase: Take 2 tablets at noon",
   "Do not take 3 tablets. After the previous phase: Take 2 tablets at noon","Unknown text. After the previous phase: Take 2 tablets at noon",
   "Take 1 tablet daily. From the end of the previous phase: Take 2 tablets at noon","After the previous phase:"]){
  const p=read(s).best(completedUtterance)?.value;expect(p?.members.some(m=>!!m.synsem.head.schedule?.phaseStartReference)).toBeFalsy();}
 expect(requireLexicalWork(phaseReferenceGrammar).ports.every(p=>!p.issues.length)).toBe(true);
});
