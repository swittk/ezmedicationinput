import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,nextDueDoses} from "../../src";
import {families,install} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import {checkBoundedGrammar} from "../../src/composition/bounded";
const epoch="2027-01-04T00:00:00Z";
const e={orderedAt:epoch,from:epoch,timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:4,eventClock:{PCM:"08:00",PCV:"19:00"}};
const carriers=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
function views(s:string,check:(w:any)=>void){
 const p=parseSig(s);expect(p.meta.leftoverText).toBeFalsy();for(const w of carriers(p)){
   check(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),q=parseSig(label,{locale});
     expect(q.meta.leftoverText,label).toBeFalsy();check(q.fhirNext);}
 }
}
it.each(["Use 1 tablet after breakfast and after dinner","ใช้ครั้งละ 1 เม็ด หลังอาหารเช้า และ หลังอาหารเย็น"])("keeps both original joint meal visits on one actual amount: %s",s=>views(s,w=>{
 const [a]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(a.amounts![0].quantity.value).toBe(1);
 expect(a.schedule!.recurrence!.anchors).toEqual(["PCM","PCV"]);expect(a.choice).toBeUndefined();
 expect(calculateTotalUnits({...e,dosage:w}).totalUnits).toBe(4);
 expect(nextDueDoses(w,e).slice(0,2).map(d=>new Date(d).getUTCHours())).toEqual([8,19]);
}));
it("keeps genuine joint clocks, including generated comma-separated English and Thai",()=>views("Take 1 tablet at 08:00 and at 20:00.",w=>{
 const [a]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(a.schedule!.recurrence!.clocks).toEqual(["08:00:00","20:00:00"]);
 expect(calculateTotalUnits({...e,dosage:w}).totalUnits).toBe(4);
}));
it("requires one actual clock branch on original and generated full clinical terms",()=>views("Take 1 tablet at 08:00 or at 20:00.",w=>{
 const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.map(x=>x.amounts![0].quantity.value)).toEqual([1,1]);
 expect(m[0].choice!.groupId).toBe(m[1].choice!.groupId);
 for(let i=0;i<m.length;i++){const way=m[i].choice!,args={...e,alternativeChoices:{[way.groupId]:way.branchId}};
  expect(calculateTotalUnits({...args,dosage:w}).totalUnits).toBe(2);
  expect(new Date(nextDueDoses(w,args)[0]).getUTCHours()).toBe(i?20:8);}
}));
it("preserves joint vs truly selected weekdays and keeps an independent measured Action distinct",()=>{
 for(const [op,n] of [["and",1],["or",2]] as const)views("Take 2 tablets on Monday "+op+" on Tuesday.",w=>{
  const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m).toHaveLength(n);expect(m.flatMap(x=>x.schedule!.recurrence!.dayOfWeek!)).toEqual(["mon","tue"]);
  if(n===2)expect(m.every(x=>x.choice?.groupId===m[0].choice!.groupId)).toBe(true);else expect(m[0].choice).toBeUndefined();});
 const q=parseSig("Take 1 tablet at 08:00 and Take 2 tablets at 20:00.");expect(q.meta.canonical.course.stages.flatMap(s=>s.administrations).map(x=>x.amounts?.[0].quantity.value)).toEqual([1,2]);
 expect(parseSig("Take 1 tablet at 08:00 and on Monday.").meta.leftoverText).toBeTruthy();
});
it("all N distinct original clock members survive without multiplying prefixes or expanding selected history",()=>{
 const parse=install(families,[completedUtterance]);let last=0;
 for(const n of [2,4,8,16,32]){const clocks=Array.from({length:n},(_,i)=>"08:"+String(i+1).padStart(2,"0"));
  const raw="Take 1 tablet at "+clocks.join(" and at ")+".",tokens=tokenize(raw,{});const p=parse.withSourceCertificate({state:new ParserState(raw,tokens),tokens,limit:tokens.length,dateSpans:[]});
  for(const row of p.sourceCertificate!.rows.filter(r=>r.id==="time.list/and"||r.id==="time.list/or"))expect(Number(row.pairFactor)).toBeLessThanOrEqual(3);
  expect(p.best(completedUtterance)?.value.members[0].synsem.head.schedule?.timeOfDay).toEqual(clocks.map(x=>x+":00"));
  expect(p.metrics.maxCellWidth).toBeLessThanOrEqual(4);
  if(last)expect(p.metrics.binaryAttempts).toBeLessThan(last*2.7);last=p.metrics.binaryAttempts;
 }
 const c=checkBoundedGrammar({lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)});
 expect(c.supported).toBe(true);const bounded=c.rows.filter(r=>r.id==="time.list/and"||r.id==="time.list/or");// An exterior Time may introduce legitimate additional live slots. The compiler still bounds each
 // indexed sort by the genuine original physical positional constituency, even without a source tape.
 const positionalWidth=Number(c.global.find(p=>p.port==="time.original-positional-roles")?.finiteSourceWidth);
 expect(Number.isFinite(positionalWidth)).toBe(true);
 expect(bounded).toHaveLength(2);
 for(const r of bounded)expect(Number(r.pairFactor)).toBeLessThanOrEqual(positionalWidth);
});
