import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,nextDueDoses} from "../../src";
const from="2027-01-04T00:00:00Z",opt={orderedAt:from,from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:4};
function views(s:string,f:(v:any)=>void) {
 const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
 for(const v of wires(parseSig(s))){f(v);for(const locale of ["en","th"] as const){
  const text=formatSig(v,"long",{locale,realizationMode:"normalized"}),p=parseSig(text,{locale});
  expect(p.meta.leftoverText,text).toBeFalsy();for(const x of wires(p))f(x);
 }}
}
it.each([
 ["Take one capsule PO at 6 PM daily",["18:00"],1,"cap"],
 ["Take 2 tabs PO at 06:30 daily",["06:30"],2,"tab"],
 ["Take 1 tablet daily at 08:00 and 20:00",["08:00","20:00"],1,"tab"]
] as const)("the authored civil period repeats the actual distinct fixed positions: %s",(source,clocks,amount,unit)=>{
 views(source,v=>{const m=importCanonicalCourse(v).stages.flatMap(s=>s.administrations)[0];
  expect(m.amounts[0].quantity).toMatchObject({value:amount,unit});expect(m.schedule?.recurrence).toMatchObject({period:1,periodUnit:"d",frequency:clocks.length});
  expect(nextDueDoses(v,opt).map(s=>s.slice(11,16))).toEqual([0,1,2,3].map(i=>clocks[i%clocks.length]));
  expect(calculateTotalUnits({...opt,dosage:v}).totalUnits).toBe(amount*clocks.length*7);
 });
});
it("two original fixed clocks cannot repeal an explicit once-daily count",()=>{
 views("Take 1 tablet once daily at 08:00 and 20:00",v=>{expect(()=>calculateTotalUnits({...opt,dosage:v})).toThrow();});
});

it.each([
 ["Take 2 tablets every morning at 08:17 every week",["08:17"],2],
 ["Take 2 tablets at 09:13 in the morning weekly",["09:13"],2],
 ["Take 1 tablet weekly in the morning at 9 am",["09:00"],1],
 ["Take 1 tablet morning at 08:17 and evening at 20:37",["08:17","20:37"],14],
 ["รับประทาน 1 เม็ด ทุกเช้า เวลา 09:00 นาน 3 วัน",["09:00"],3],
 ["Take 1 tablet every other morning at 08:00",["08:00"],4],
 ["Take 1 tablet nightly at 02:05",["02:05"],7],
] as const)("one stated hour refines the actual compatible daypart, not its configurable clinic clock: %s",(s,hours,total)=>views(s,v=>{
 const q={...opt,eventClock:{MORN:"06:21",EVE:"18:44",NIGHT:"23:19"}};const due=nextDueDoses(v,q);
 expect(due.length).toBeGreaterThan(0);expect(due.map(d=>d.slice(11,16))).toEqual(due.map((_,i)=>hours[i%hours.length]));
 expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(total);
}));
it.each(["Take 1 tablet every morning at 22:00 weekly","Take 1 tablet every afternoon at 02:05"])("a contradicting point does not turn its broad position into another due dose: %s",s=>{
 for(const v of [parseSig(s).fhir,parseSig(s).fhirNext]){expect(nextDueDoses(v,opt)).toEqual([]);expect(()=>calculateTotalUnits({...opt,dosage:v})).toThrow();}
});

it.each([
 ["In the morning and at 20:15, take 2 tablets",["06:21","20:15"],28],
 ["Take 1 tablet weekly at 8 am and at bedtime",["08:00","21:24"],2],
 ["Take 1 tablet at bedtime and at 8 am once weekly",["08:00"],1],
 ["Take 1 tablet in the morning and in the evening and at 21:45",["06:21","19:32","21:45"],21],
] as const)("coordinated original visit positions preserve fixed and configured clocks, not a substituted guessed hour: %s",(s,hours,total)=>views(s,v=>{
 const q={...opt,eventClock:{MORN:"06:21",EVE:"19:32",HS:"21:24"}};const due=nextDueDoses(v,q);
 expect(due.map(d=>d.slice(11,16))).toEqual([0,1,2,3].map(i=>hours[i%hours.length]));
 expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(total);
}));
it.each(["Take 1 tablet at noon or at 20:12 and at 22:16","At noon or at 20:12 and at 22:16, take 1 tablet"])("does not promote the chosen side of heterogeneous OR to a required visit: %s",s=>views(s,v=>{
 const m=importCanonicalCourse(v).stages.flatMap(s=>s.administrations);
 const options=m.filter(a=>a.choice).map(a=>a.choice!);expect(options).toHaveLength(2);
 expect(options[0].groupId).toBe(options[1].groupId);
 expect(()=>calculateTotalUnits({...opt,dosage:v})).toThrow();
 const outputs=options.map(c=>{const q={...opt,alternativeChoices:{[c.groupId]:c.branchId}};
  return [calculateTotalUnits({...q,dosage:v}).totalUnits,nextDueDoses(v,q).slice(0,2).map(d=>d.slice(11,16))]});
 expect(outputs).toContainEqual([7,["12:00","12:00"]]);expect(outputs).toContainEqual([14,["20:12","22:16"]]);
}));

it.each([false,true])("a reviewed count stays on its own measured administration beside both conflicting positions (preceding phase: %s)",prior=>{
 const source=(prior?"Take 1 tablet at noon for 2 days then ":"")+"Take 2 tablets once daily at bedtime and at 8 am";
 const q={...opt,eventClock:{HS:"21:24"}},conflict=expect.objectContaining({code:"frequency-clock-count-conflict"});
 const p=parseSig(source);
 for(const l of ["en","th"] as const)expect(formatSig(p.meta.canonical.course!,"long",{locale:l,realizationMode:"normalized"})).toContain(l==="en"?"Timing requires review: QD":"ต้องตรวจสอบช่วงเวลา: QD");
 views(source,v=>{
   const rows=importCanonicalCourse(v).stages.flatMap(s=>s.administrations),last=rows[rows.length-1];
   expect(rows.map(m=>m.amounts?.[0].quantity.value)).toEqual(prior?[1,2]:[2]);
   if(prior){const r=rows[0].schedule!.recurrence!;
    expect(r.anchors).toEqual(["NOON"]);expect(r.courseLength?.value).toBe(2);
    expect(r.courseLength?.code??r.courseLength?.unit).toBe("d");}
   expect(last.amounts?.[0].quantity.unit).toBe("tab");expect(last.schedule?.code?.coding?.[0]?.code).toBe("QD");
   expect(last.schedule?.recurrence).toMatchObject({frequency:1,period:1,periodUnit:"d",clocks:["08:00:00"],anchors:["HS"]});
   expect(()=>nextDueDoses(v,q)).toThrowError(conflict);
   expect(()=>calculateTotalUnits({...q,dosage:v})).toThrowError(conflict);
 });
});
it("a plain civil period still licenses both positions; an unaccounted review cannot license a dose",()=>{
 const q={...opt,eventClock:{HS:"21:24"}};
 views("Take 2 tablets daily at bedtime and at 8 am",v=>{
  expect(nextDueDoses(v,q).map(d=>d.slice(11,16))).toEqual(["08:00","21:24","08:00","21:24"]);
  expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(28);
 });
 for(const s of ["Take 2 tablets once daily (Timing requires review: QD) at 8 am",
   "Take 2 tablets once daily (Timing requires review: BID)","2 tablets (Timing requires review: QD)"]){
   const p=parseSig(s);for(const v of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
    expect(nextDueDoses(v,q)).toEqual([]);expect(()=>calculateTotalUnits({...q,dosage:v})).toThrow();
   }
 }
});
