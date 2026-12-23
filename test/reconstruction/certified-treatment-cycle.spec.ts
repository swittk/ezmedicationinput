import {it,expect} from "vitest";
import {calculateTotalUnits,nextDueDoses,importCanonicalCourse,toFhirR5Dosages,parseSig,formatSig} from "../../src";
import {tokenize} from "../../src/parser";import {families,install} from "../../src/composition/registry";import {ParserState} from "../../src/parser-state";import {completedUtterance} from "../../src/composition/grammar/program/completion";
const base={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:49,durationUnit:"d" as const,limit:64};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(q=>JSON.parse(JSON.stringify(q)));
type Fixture={source:string;qty:number;on:number;off:number;cycles?:number;hours:readonly number[];dosesPerCycle?:number};
const cases:Fixture[]=[
 {source:"Take 1 tablet at noon for 2 days then stop for 3 days repeat for 2 cycles",qty:1,on:2,off:3,cycles:2,hours:[12]},
 {source:"Take 1 tablet at noon for 2 days then stop for 3 days repeat for 1 cycle",qty:1,on:2,off:3,cycles:1,hours:[12]},
 {source:"Take 2 tablets at bedtime for 1 week then hold for 3 days and repeat for 2 cycles",qty:2,on:7,off:3,cycles:2,hours:[22]},
 {source:"Take 1 tablet at 08:00 for 7 days then stop for 1 week repeat",qty:1,on:7,off:7,hours:[8]},
 {source:"Take 1 tablet every 6 hours for 3 doses for 2 days then stop for 3 days repeat for 2 cycles",qty:1,on:2,off:3,cycles:2,hours:[0,6,12,18],dosesPerCycle:3},
 {source:"Take 1 tablet at noon for 2 days. Repeat this schedule every 5 days for 3 cycles.",qty:1,on:2,off:3,cycles:3,hours:[12]},
 {source:"รับประทานครั้งละ 1 เม็ด ตอนเที่ยง เป็นเวลา 2 วัน จากนั้นเว้นยา 3 วัน แล้วทำซ้ำทุก 5 วัน รวม 2 รอบ",qty:1,on:2,off:3,cycles:2,hours:[12]}];
it.each(cases)("repeats only the explicitly bound course: $source",c=>{
 const intended:number[]=[];for(let k=0;k<(c.cycles??128)&&intended.length<64;k++){
 let emitted=0;for(let i=0;i<c.on;i++)for(const hour of c.hours){if(emitted++<(c.dosesPerCycle??Infinity))intended.push(Date.UTC(2027,0,4+k*(c.on+c.off)+i,hour));}}
 const wanted=intended.slice(0,64),supply=intended.filter(v=>v<Date.UTC(2027,0,4+49)).length*c.qty;
 const check=(d:any)=>{const course=importCanonicalCourse(d),as=course.stages.flatMap(s=>s.administrations);
 expect(as.filter(a=>a.amounts.some(q=>q.quantity.unit==="tab")).map(a=>a.amounts[0].quantity.value)).toEqual([c.qty]);
 expect(course.cycleCount).toBe(c.cycles);expect(nextDueDoses(d,base).map(Date.parse)).toEqual(wanted);expect(calculateTotalUnits({...base,dosage:d}).totalUnits).toBe(supply);};
 const p=parseSig(c.source);expect(p.meta.leftoverText).toBeFalsy();for(const w of wires(p)){check(w);
 for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),fresh=parseSig(label,{locale});expect(fresh.meta.leftoverText,label).toBeFalsy();for(const v of wires(fresh))check(v);}}
});
it.each(["then do not stop for 3 days repeat","then hold your breath for 3 days repeat","then stop for 1 to 3 days repeat","then stop for 3 hours repeat",
 "then stop for 3 days or repeat","then stop for 3 days repeat for 3 doses","then stop for 3 days repeat or take 2 tablets at bedtime",
 "then stop for 3 days repeat this schedule every 2 days","then stop for 3 days repeat this schedule every 12 days"])("never manufactures an executable root recurrence from %s",suffix=>{
 const source="Take 1 tablet at noon for 2 days "+suffix;for(const w of wires(parseSig(source))){
 const c=importCanonicalCourse(w);expect(c.cycleInterval).toBeUndefined();expect(c.cycleCount).toBeUndefined();expect(nextDueDoses(w,base)).toEqual([]);}
});
it("certifies source incidence for the actual course receiver and both original slots in the replay argument",()=>{
 const s=cases[0].source,tokens=tokenize(s,{}),g=install(families,[completedUtterance]),r=g.withSourceCertificate({state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[],options:{}});
 expect(r.sourceCertificate?.supported).toBe(true);expect(r.best(completedUtterance)).toBeDefined();
});
