import {describe,expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,nextDueDoses,toFhirR5Dosages} from "../../src";
const at="2027-01-04T00:00:00Z",query={orderedAt:at,from:at,timeZone:"UTC",limit:2};
const carriers=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)];
const copy=<T,>(x:T):T=>JSON.parse(JSON.stringify(x));
describe("two authentic civil boundaries constrain a visit without inventing either endpoint as its time",()=>{
 it.each([
  ["Take 1 tablet at 8:00-10:00 pm","20:00:00","22:00:00",false],["Take 1 tablet from 8:00 to 10:00 pm daily","20:00:00","22:00:00",true],
  ["Take 1 tablet between 11:30 and 1:00 am","23:30:00","01:00:00",false],["Take 1 tablet between 08:00 and 10:00 pm","08:00:00","22:00:00",false],
  ["Take 1 tablet at 8:00am-10:00pm","08:00:00","22:00:00",false],["Take 1 tablet at 13:00-2:00 pm","13:00:00","14:00:00",false],
  ["รับประทานครั้งละ 1 เม็ด ระหว่าง 08:00 และ 10:00","08:00:00","10:00:00",false],
 ] as const)("%s",(input,start,end,daily)=>{
  function actual(p:ReturnType<typeof parseSig>){for(const x of carriers(p)){const w=copy(x),ms=importCanonicalCourse(w).stages[0].administrations;
   expect(ms).toHaveLength(1);expect(ms[0].amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});
   const r=ms[0].schedule?.recurrence;expect(r?.clockWindow).toEqual({start,end,endInclusive:true});expect(r?.clocks).toBeUndefined();
   if(daily)expect(r).toMatchObject({frequency:1,period:1,periodUnit:"d"});else expect(nextDueDoses(w,query)).toEqual([]);
  }}
  const p=parseSig(input);actual(p);
  for(const x of carriers(p))for(const locale of ["en","th"] as const)actual(parseSig(formatSig(copy(x),"long",{locale,realizationMode:"normalized"}),{locale}));
 });
 it("requires a genuine range separator, never converts ungoverned AND into a window",()=>{
  for(const w of carriers(parseSig("Take 1 tablet at 08:00 and 10:00 pm"))){const r=importCanonicalCourse(copy(w)).stages[0].administrations[0].schedule?.recurrence;
   expect(r?.clocks).toEqual(["08:00:00","22:00:00"]);expect(r?.clockWindow).toBeUndefined();expect(nextDueDoses(copy(w),query).map(t=>t.slice(11,16))).toEqual(["08:00","22:00"]);}
 });
 it("attaches a selected hold window to the warning, not the patient schedule",()=>{
  const p=parseSig("Take 1 tablet at 8 am and 9 pm. If dizzy, hold the dose 8:00 to 10:00 pm.");
  function check(q:ReturnType<typeof parseSig>){for(const w of carriers(q)){const m=importCanonicalCourse(copy(w)).stages[0].administrations[0];
   expect(m.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});
   expect(m.schedule?.recurrence?.clockWindow).toBeUndefined();expect(m.schedule?.recurrence?.clocks).toEqual(["08:00:00","21:00:00"]);
   expect(m.conditionTarget).toMatchObject({allocationUnresolved:true,clockWindow:{start:"20:00:00",end:"22:00:00",endInclusive:true},condition:{kind:"not",condition:{finding:{code:"404640003"}}}});
  }}
  check(p);for(const w of carriers(p))for(const locale of ["en","th"] as const)check(parseSig(formatSig(copy(w),"long",{locale,realizationMode:"normalized"}),{locale}));
 });
 it.each([["between 8-10 pm daily","between 8-10 pm",true],["8-10 AM","8-10 AM",false]] as const)("preserves the entire incomplete civil interval for review: %s",(phrase,clock,daily)=>{
  const p=parseSig("Take 1 tablet "+phrase+".");
  function actual(q:ReturnType<typeof parseSig>){for(const x of carriers(q)){const w=copy(x),m=importCanonicalCourse(w).stages[0].administrations[0];
   expect(m.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});expect(m.schedule?.recurrence?.clocks).toBeUndefined();expect(m.schedule?.recurrence?.clockWindow).toBeUndefined();
   expect(m.provisionalSchedule?.code?.text?.toLowerCase()).toBe(clock.toLowerCase());
   if(daily)expect(m.provisionalSchedule?.recurrence).toMatchObject({frequency:1,period:1,periodUnit:"d"});
   expect(nextDueDoses(w,query)).toEqual([]);
  }}actual(p);for(const x of carriers(p))for(const locale of ["en","th"] as const)actual(parseSig(formatSig(copy(x),"long",{locale,realizationMode:"normalized"}),{locale}));
 });
 it("keeps Friday on the incomplete negative interval, not as a whole-day exclusion or another administration",()=>{
  const p=parseSig("Take 1 tablet at 8 am and 9 pm. Hold between 8-10 pm on Friday.");
  function actual(q:ReturnType<typeof parseSig>){for(const x of carriers(q)){const w=copy(x),m=importCanonicalCourse(w).stages[0].administrations[0];
    expect(m.amounts?.[0].quantity.value).toBe(1);expect(m.schedule?.recurrence?.clocks).toEqual(["08:00:00","21:00:00"]);
    expect(m.conditionTarget).toMatchObject({allocationUnresolved:true,incompleteClockWindow:true,excludedWeekdays:["fri"]});
    expect(m.conditionTarget?.clockWindow).toBeUndefined();expect(m.excludedWeekdays??[]).not.toContain("fri");
    const friday="2027-01-01T00:00:00Z";expect(()=>nextDueDoses(w,{...query,from:friday,orderedAt:friday})).toThrowError(expect.objectContaining({code:"condition-allocation-unresolved"}));
  }}actual(p);for(const x of carriers(p))for(const locale of ["en","th"] as const)actual(parseSig(formatSig(copy(x),"long",{locale,realizationMode:"normalized"}),{locale}));
 });

});
