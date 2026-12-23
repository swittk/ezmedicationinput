import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages,getMedicationLexerLocalePack,registerMedicationLexerLocalePack} from "../../src";
import {families,install} from "../../src/composition/registry";
import {standingTime} from "../../src/composition/grammar/temporal/intersection";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const parseOptions={datePolicy:{referenceDate:"2027-01-01"}};
const env={from:"2027-01-01T00:00:00Z",orderedAt:"2027-01-01T00:00:00Z",timeZone:"UTC",durationValue:31,durationUnit:"d" as const,limit:4};
const representations=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
const date=(month:number,day:number,hour=0)=>Date.UTC(2027,month-1,day,hour);
const cases=[
 {s:"Take 1 tablet at 08:00 on the first Monday of every month.",qty:1,supply:1,due:[date(1,4,8),date(2,1,8),date(3,1,8),date(4,5,8)]},
 {s:"กิน 2 เม็ด ตอนเที่ยง ในวันศุกร์สุดท้ายของแต่ละเดือน",qty:2,supply:2,due:[date(1,29,12),date(2,26,12),date(3,26,12),date(4,30,12)]},
 {s:"Take 1 tablet every morning on the first Monday of each month",qty:1,supply:1,due:[date(1,4,8),date(2,1,8),date(3,1,8),date(4,5,8)]},
 {s:"Take 1 tablet on days 1 to 5 of every month twice daily",qty:1,supply:10,due:[date(1,1,8),date(1,1,20),date(1,2,8),date(1,2,20)]},
 {s:"Take 1 tablet on the fifth Monday of each month at 08:00",qty:1,supply:0,due:[date(3,29,8),date(5,31,8),date(8,30,8),date(11,29,8)]},
 {s:"Take 2 tablets every 3rd day",qty:2,supply:22,due:[date(1,1),date(1,4),date(1,7),date(1,10)]}
];
it.each(cases)("retains the true selected date(s), original dose and window supply on original and own normalized four wires: $s",c=>{
 const check=(d:ReturnType<typeof representations>[number])=>{
  const a=importCanonicalCourse(d).stages.flatMap(s=>s.administrations).find(a=>a.amounts.some(n=>n.quantity.unit==="tab"));
  expect(a?.amounts[0].quantity.value).toBe(c.qty);
  expect(nextDueDoses(d,env).map(Date.parse)).toEqual(c.due);expect(calculateTotalUnits({...env,dosage:d}).totalUnits).toBe(c.supply);
 };
 const p=parseSig(c.s,parseOptions);expect(p.meta.leftoverText).toBeFalsy();
 for(const d of representations(p)){check(d);
  for(const locale of ["en","th"] as const){const own=formatSig(d,"long",{locale,realizationMode:"normalized"}),q=parseSig(own,{locale,...parseOptions});
   expect(q.meta.leftoverText,own).toBeFalsy();for(const r of representations(q))check(r);}
 }
});
it.each(["twice daily on the first Monday of every month","every 6 hours on the last Friday of every month"])("preserves an unrepresentable cross-basis %s without creating extra visits",text=>{
 const p=parseSig("Take 1 tablet "+text,parseOptions);
 for(const d of representations(p)){
  const a=importCanonicalCourse(d).stages.flatMap(s=>s.administrations).find(a=>a.amounts.some(n=>n.quantity.unit==="tab"));
  expect(a?.amounts[0].quantity.value).toBe(1);expect(nextDueDoses(d,env)).toEqual([]);expect(()=>calculateTotalUnits({...env,dosage:d})).toThrowError(expect.objectContaining({code:"timing-required"}));
  for(const locale of ["en","th"] as const){const q=parseSig(formatSig(d,"long",{locale,realizationMode:"normalized"}),{locale,...parseOptions});
   for(const r of representations(q)){expect(nextDueDoses(r,env)).toEqual([]);}}
 }
});
const parser=install(families,[standingTime,completedUtterance]);
function query(s:string,locale="en"){const opts={...parseOptions,locale},tokens=tokenize(s,opts);
 return parser.withSourceCertificate({state:new ParserState(s,tokens),options:opts,tokens,limit:tokens.length,dateSpans:[]});}
it("requires the proper numeric category, actual bounded membership, original calendar frame and weekday",()=>{
 for(const s of ["days 0 of every month","days 5-2 of every month","days 28-32 of every month","days 1 to 40 of every month",
   "days 1 tablet to 5 tablets of every month","days 1 to 5 million of every month","days 2.5 of every month","days 1 to 3", "first of each month","sixth Monday of every month"])
    expect(query(s).best(standingTime),s).toBeUndefined();
 const c=query("Take 1 tablet on days 1 to 5 of every month twice daily, maximum 3 tablets per day.").sourceCertificate!;
 expect(c.supported).toBe(true);
});
it("a newly registered calendar pack supplies its terminology to the same operation and changes only at its provider revision",()=>{
 const old=getMedicationLexerLocalePack("en")!,orig=old.monthlyCalendar!,word="foomonth",s="on days 1 to 3 "+word;
 expect(query(s).best(standingTime)).toBeUndefined();
 try{registerMedicationLexerLocalePack({...old,monthlyCalendar:{...orig,monthFrames:[...orig.monthFrames??[],[word]]}});
   expect(query(s).best(standingTime)?.value.schedule.dayOfMonth).toEqual([1,2,3]);
   expect(query("on days 1 to 3 unrelated").best(standingTime)).toBeUndefined();
 }finally{registerMedicationLexerLocalePack(old);}
 expect(query(s).best(standingTime)).toBeUndefined();
});
