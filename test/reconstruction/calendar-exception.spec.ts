import {it,expect} from "vitest";
import {recognize} from "../../src/composition/registry";import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";import {parseSig,formatSig,calculateTotalUnits,nextDueDoses,importCanonicalCourse,toFhirR5Dosages} from "../../src";
const q={durationValue:7,durationUnit:"d" as const,timeZone:"UTC",from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",limit:7};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>JSON.parse(JSON.stringify(v)));
const all=["2027-01-04","2027-01-05","2027-01-06","2027-01-07","2027-01-08","2027-01-09","2027-01-10"];
it.each([["Take 1 tablet daily except wknd",all.slice(0,5)],["Take 1 tablet daily except Monday",all.slice(1)],["Take 1 tablet daily except 2027-01-06",all.filter(x=>x!==all[2])],["รับประทาน 1 เม็ด วันละครั้ง ยกเว้นวันหยุด",all.slice(0,5)],["Take 1 tablet daily except workdays",all.slice(5)]])("selects the same actual dated exceptions in typed and fresh bilingual views: %s",(s,n)=>{
 function check(w:any){const reg=importCanonicalCourse(w).stages.flatMap(st=>st.administrations).filter(a=>a.amounts?.length);
 expect(reg).toHaveLength(1);expect(reg[0].amounts![0].quantity.value).toBe(1);expect((reg[0].excludedDates?.length??0)+(reg[0].excludedWeekdays?.length??0)).toBeGreaterThan(0);
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(n.length);
 expect(nextDueDoses(w,q).map(x=>x.slice(0,10)).filter(x=>x<=all[6])).toEqual(n);}
 const p=parseSig(String(s));expect(p.meta.leftoverText).toBeFalsy();
 for(const w of wires(p)){check(w);for(const locale of ["en","th"]){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}); const fresh=parseSig(label,{locale});expect(fresh.meta.leftoverText,label).toBeFalsy();for(const x of wires(fresh))check(x);}}
});
it("does not turn an unscheduled exception into daily cadence or a signed dose into medicine",()=>{
 for(const w of wires(parseSig("Take 2 tablets except Friday."))){const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(x=>x.amounts?.length);
 expect(a?.excludedWeekdays).toEqual(["fri"]);expect(a?.schedule?.recurrence?.frequency).toBeUndefined();expect(nextDueDoses(w,q)).toEqual([]);}
 for(const w of wires(parseSig("Do not take 2 tablets daily except Friday. Take 1 tablet at noon."))){const acts=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(acts.filter(x=>x.amounts?.length).map(x=>x.amounts![0].quantity.value)).toEqual([1]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(7);}
});
it("bounds an actual course with a separate dose ceiling and a right-closed series of excluded civil dates without a list-length cutoff",()=>{
 const start=Date.UTC(2027,0,5),mk=(i:number)=>new Date(start+86400000*i).toISOString().slice(0,10);
 for(const n of [2,4,8,16,32,64]){const days=Array.from({length:n},(_,i)=>mk(i)),source="Take 1 tablet daily maximum 3 tablets per day except "+days.join(" and ")+".",options={locale:"en"};
 const tk=tokenize(source,options),ctx={state:new ParserState(source,tk),tokens:tk,limit:tk.length,dateSpans:[],options},p=recognize.withSourceCertificate(ctx);
 expect(p.sourceCertificate?.supported).toBe(true);
 const item=importCanonicalCourse(parseSig(source,options).fhir).stages.flatMap(s=>s.administrations).find(x=>x.amounts?.length);
 expect(item?.excludedDates).toEqual(days);expect(item?.amounts?.[0].quantity.value).toBe(1);
 const row=p.sourceCertificate?.rows.find(r=>r.id==="calendar.time-with-closed-exception");expect(row).toBeTruthy();
 expect(Number(row?.pairFactor)).toBe(1);}
});
it("applies an authored exception only to its own medication and keeps a fully excluded regimen nonexecuting",()=>{
 const a="Take 2 tablets daily except weekends.",b="Take 1 tablet at noon.";for(const s of [a+" "+b,b+" "+a]){
 for(const w of wires(parseSig(s))){const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
 expect(m.find(x=>x.amounts![0].quantity.value===1)?.excludedWeekdays).toBeUndefined();
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(17);}}
 for(const w of wires(parseSig("Take 1 tablet on Monday except Monday."))){expect(nextDueDoses(w,q)).toEqual([]);
 const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.some(x=>x.excludedWeekdays?.some(day=>day==="mon"))).toBe(true);}
});

it.each([
 ["รับประทาน 1 เม็ด วันละครั้ง ทุกวันยกเว้นวันอาทิตย์",1],
 ["Take 1 tablet twice daily every day except Sunday",2],
 ["Take 1 tablet once daily every day except Sunday",1],
 ["รับประทาน 1 เม็ด วันละ 2 ครั้ง ทุกวัน ยกเว้นวันอาทิตย์",2]
] as const)("the civil domain of an exception does not replace separately authored visits: %s",(s,count)=>{
 const query={...q,limit:14,frequencyDefaults:{byCode:{QD:["08:00"],BID:["08:00","20:00"]},byFrequency:{"freq:1/d":["08:00"],"freq:2/d":["08:00","20:00"]}}};
 function check(w:ReturnType<typeof wires>[number]){
  const a=importCanonicalCourse(w).stages.flatMap(st=>st.administrations).find(a=>a.amounts?.length)!;
  expect(a.schedule?.recurrence?.frequency).toBe(count);expect(a.excludedWeekdays).toEqual(["sun"]);
  expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(count*6);
  const dates=nextDueDoses(w,query).map(t=>t.slice(0,10)).filter(d=>d<=all[6]);
  expect(dates).toEqual(all.slice(0,6).flatMap(d=>Array.from({length:count},()=>d)));
 }
 const p=parseSig(s);expect(p.meta.leftoverText).toBeFalsy();
 for(const w of wires(p)){check(w);for(const locale of ["en","th"]){const cold=parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale});expect(cold.meta.leftoverText).toBeFalsy();for(const v of wires(cold))check(v);}}
});
it.each(["Take 1 tablet twice daily once daily except Sunday","รับประทาน 1 เม็ด วันละ 2 ครั้ง วันละครั้ง ยกเว้นวันอาทิตย์","Take 1 tablet BID QD except Sunday"])("an explicit incompatible count is never a universal-day noun: %s",s=>{
 for(const v of wires(parseSig(s)))expect(()=>calculateTotalUnits({...q,dosage:v})).toThrow();
});
