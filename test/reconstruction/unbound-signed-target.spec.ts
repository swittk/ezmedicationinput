import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
const from="2027-01-04T00:00:00Z",q={from,orderedAt:from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function wires(src:string,locale?:string){const p=parseSig(src,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
function each(src:string,check:(v:ReturnType<typeof wires>[number])=>void){for(const w of wires(src)){check(w);for(const locale of ["en","th"])for(const z of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(z);}}
const hold="Withhold 2 puffs at 08:00",rinse="Rinse mouth after whichever is used";
for(const parts of [[hold],[hold,rinse],[rinse,hold],[rinse,hold,rinse]]){
 it("retains original unassigned target and separate nondosing care: "+parts.join(". "),()=>each(parts.join(". ")+".",w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),frames=rows.flatMap(m=>m.syntax?.instructionGraph?.actions??[]);
  const signed=frames.filter(f=>f.predicate.lemma==="withhold-administration"||f.predicate.lemma==="administer"&&f.polarity==="negate");
  expect(signed).toHaveLength(1);const args=signed[0].args;expect(args.some(a=>a.role==="amount"&&a.normalized==="puff"&&a.text.includes("2"))).toBe(true);
  expect(args.some(a=>a.role==="time"&&a.normalized==="08:00:00")).toBe(true);
  expect(frames.filter(f=>f.predicate.lemma==="rinse_mouth"&&f.args.some(a=>a.role==="activity"&&a.text==="whichever is used"))).toHaveLength(parts.filter(p=>p===rinse).length);
  expect(rows.flatMap(m=>m.amounts??[])).toEqual([]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(0);expect(nextDueDoses(w,{...q,limit:2})).toEqual([]);
 }));}
it("retains every selected weekday on a single warning without turning it into two medicine visits",()=>each("Hold on Monday and Wednesday.",w=>{
 const fs=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(m=>m.syntax?.instructionGraph?.actions??[]),a=fs.flatMap(f=>f.args).filter(a=>a.role==="time");expect(a.map(x=>x.normalized)).toEqual(["mon","wed"]);
 expect(nextDueDoses(w,{...q,limit:2})).toEqual([]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(0);
}));
it("an unassigned original conditional target keeps its own predicate",()=>each("If dizzy, hold 2 tablets.",w=>{
 const gs=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(m=>m.syntax?.instructionGraph?[m.syntax.instructionGraph]:[]);
 expect(gs.some(g=>g.relations?.some(r=>r.kind==="if"&&r.toActionIndex!==undefined&&g.actions[r.toActionIndex]?.args.some(a=>a.role==="amount"&&a.normalized==="tab")))).toBe(true);
 expect(nextDueDoses(w,{...q,limit:2})).toEqual([]);
}));
it.each([hold+". Inhale 2 puffs at 08:00.", "Inhale 2 puffs at 08:00. "+hold+".", hold+". "+rinse+". Inhale 2 puffs at 08:00."])("cannot release a potentially matching prescription through the nondosing-only closure: %s",src=>each(src,w=>expect(nextDueDoses(w,{...q,limit:1})).toEqual([])));
it("does not change the opposing positive inhalation",()=>each("Inhale 2 puffs at 08:00.",w=>expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(14)));

it.each(["Take 1 tablet daily for 7 days. Hold on Monday and Wednesday.",
 "Hold the dose on Monday and Wednesday. Take 1 tablet daily for 7 days."])("binds every original weekday to its adjacent whole-dose regimen in either order: %s",src=>each(src,w=>{
 const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(m=>m.amounts?.length);expect(m!.amounts![0].quantity?.value).toBe(1);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(5);
 expect(nextDueDoses(w,{...q,limit:10}).map(d=>d.slice(0,10))).toEqual(["2027-01-05","2027-01-07","2027-01-08","2027-01-09","2027-01-10"]);
}));
it.each(["Withhold 3 tablets on Friday.","Hold the morning dose on Friday."])("a separately addressed target cannot clear an entire weekday: %s",suffix=>{
 const src="Take 1 tablet daily at noon. "+suffix;for(const w of wires(src)){
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(rows.some(m=>m.excludedWeekdays?.length)).toBe(false);
 }
});
