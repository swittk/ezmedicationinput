import {expect,it} from "vitest";
import {parseSig,formatSig,registerMedicationLanguagePack,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
const env={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:4,
 eventClock:{MORN:"08:17",EVE:"18:44"},frequencyDefaults:{byCode:{QD:["10:31"],BID:["09:23","22:19"]},byFrequency:{"freq:2/d":["09:47","21:11"]}}};
const carriers=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
function views(source:string,check:(w:any)=>void){for(const w of carriers(parseSig(source))){check(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),p=parseSig(label,{locale});expect(p.meta.leftoverText,label).toBeFalsy();for(const cold of carriers(p))check(cold);}}}
it.each([
 ["Take 1 tablet each morning and evening",1],["Take 1 tablet each morning and each evening",1],
 ["Take 1 tablet every other morning and evening",2],["Every other morning and evening, take 1 tablet",2],
 ["Take 1 tablet in the morning and in the evening",undefined]
] as const)("the period belongs to the authored civil positions, not a frequency default: %s",(source,period)=>{
 views(source,w=>{const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations)[0],s=m.schedule?.recurrence;
 expect(m.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});expect(s?.period).toBe(period);expect(s?.anchors).toEqual(["MORN","EVE"]);
 expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(period===2?8:14);
 const next=period===2?"06":"05";expect(nextDueDoses(w,env).map(t=>t.slice(8,16))).toEqual(["04T08:17","04T18:44",next+"T08:17",next+"T18:44"]);});
});
it.each(["Take 1 tablet every other morning or evening","Take 1 tablet each morning or each evening"])("a selected civil alternative does not execute the other branch: %s",source=>{
 const period=source.includes("other")?2:1;
 views(source,w=>{const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(rows).toHaveLength(2);expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow();
 for(const [i,m] of rows.entries()){const c=m.choice!,q={...env,alternativeChoices:{[c.groupId]:c.branchId}};
 expect(m.schedule?.recurrence?.period).toBe(period);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(period===2?4:7);
 expect(nextDueDoses(w,q).slice(0,2).map(t=>t.slice(8,16))).toEqual([i?"04T18:44":"04T08:17",(period===2?"06":"05")+(i?"T18:44":"T08:17")]);}});
});
it.each(["Take 1 tablet QD in the morning and in the evening","Take 1 tablet once daily in the morning and in the evening"])("an explicitly conflicting visit count cannot be converted to an uncounted civil day: %s",source=>{
 for(const w of carriers(parseSig(source)))expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow();
});
it.each(["Every other morning and now, take 1 tablet","Every other morning and before meals, take 1 tablet"])("a civil selector cannot promote a non-day-indexable member into its recurrent pair: %s",source=>{
 for(const w of carriers(parseSig(source))){
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(rows.some(m=>{const r=m.schedule?.recurrence;return r?.period===2&&(r.anchors?.length??0)>1;})).toBe(false);}
});

it("a longer registered calendar selector stays on the second dosing instruction",()=>{
 const locale="qev",words="lect nor tem rio sep vi kel lum".split(" ");
 registerMedicationLanguagePack({locale,rendering:{words:[{field:"method",forms:[]},{field:"quantity",digits:true},{field:"unit",forms:{}}]},lexicon:{periodMultipliers:[{words,scope:"standalone",multiplier:3}]}});
 const p=parseSig("Take 1 tablet at noon; take 2 tablets "+words.join(" ")+" morning and evening",{locale});expect(p.meta.leftoverText).toBeFalsy();
 for(const w of carriers(p)){const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.map(m=>[m.amounts[0].quantity.value,m.schedule?.recurrence?.anchors])).toEqual([[1,["NOON"]],[2,["MORN","EVE"]]]);
  expect(rows[1].schedule?.recurrence?.period).toBe(3);expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(19);
  expect(nextDueDoses(w,{...env,limit:7}).map(t=>t.slice(8,16))).toEqual(["04T08:17","04T12:00","04T18:44","05T12:00","06T12:00","07T08:17","07T12:00"]);
 }
});

it.each([
 ["Take 2 tablets every morning every week",4,["04T08:17","11T08:17"]],
 ["Take 2 tablets every morning every two weeks",2,["04T08:17","18T08:17"]],
 ["Take 2 tablets every morning and evening every week",8,["04T08:17","04T18:44","11T08:17"]],
 ["Take 2 tablets every morning and evening once weekly",4,["04T08:17","11T08:17"]],
 ["Take 2 tablets every morning and evening every two weeks",4,["04T08:17","04T18:44","18T08:17"]]
] as const)("an outer civil cadence governs actual selected positions without duplicating their day: %s",(source,total,next)=>{
 views(source,w=>{const q={...env,durationValue:14,limit:next.length},rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(rows.find(x=>x.amounts?.length)?.amounts?.[0].quantity.value).toBe(2);
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
 expect(nextDueDoses(w,q).map(x=>x.slice(8,16))).toEqual(next);});
});
it("an alternate morning cannot be turned into a plain weekly position",()=>{
 for(const w of carriers(parseSig("Take 1 tablet every other morning every week"))){
  const due=nextDueDoses(w,env);expect(due).toEqual([]);}
});
