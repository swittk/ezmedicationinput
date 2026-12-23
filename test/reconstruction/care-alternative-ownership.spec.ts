import {expect,it} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,nextDueDoses,toFhirR5Dosages} from "../../src";
import {recognize} from "../../src/composition/registry";
import {completedUtterance,positiveLocalTerm} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const options={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
function chart(text:string){const tokens=tokenize(text,{});return recognize({state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]});}
it.each([true,false])("selects either the original timed care or the true medication; never both, in either order (care first %s)",(first)=>{
 const care="rinse mouth for 10 minutes at noon",med="take 2 tablets at bedtime",text=first?care+" or "+med:med+" or "+care,p=parseSig(text);
 const check=(x:typeof p)=>{const course=x.meta.canonical.course!,members=course.stages[0].administrations;
  expect(members).toHaveLength(2);const care=members[first?0:1],drug=members[first?1:0];
  expect(care.choice!.groupId).toBe(drug.choice!.groupId);expect(care.choice!.branchId).not.toBe(drug.choice!.branchId);
  const args=care.syntax?.instructionGraph?.actions[0]?.args;
  expect(args?.find(a=>a.role==="duration")?.quantity).toEqual({value:10,unit:"min"});
  expect(args?.some(a=>a.role==="time")).toBe(true);expect(care.amounts?.length??0).toBe(0);expect(drug.amounts[0].quantity?.value).toBe(2);
  for(const dosage of [course,x.fhir,x.fhirNext,toFhirR5Dosages(x.fhirNext)])for(const [m,total] of [[care,0],[drug,4]] as const){
   const choice=m.choice!,settings={...options,alternativeChoices:{[choice.groupId]:choice.branchId}};
   expect(calculateTotalUnits({...settings,dosage}).totalUnits).toBe(total);
   expect(nextDueDoses(dosage,settings).length).toBe(total?2:0);
  }
 };check(p);
 // The protected term does not license implicit repetition of the drug.
 const c=chart(text);expect(c.best(positiveLocalTerm)).toBeUndefined();
 for(const dosage of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])for(const locale of ["en","th"] as const){
  const label=formatSig(dosage,"long",{locale,realizationMode:"normalized"});check(parseSig(label,{locale}));
 }
});
it("requires an original positive care owner, actual alternative marker and actual operand dose",()=>{
 for(const s of ["Do not crush or take 2 tablets","Take 2 tablets or do not crush","Take Zorbix or take 2 tablets","Choose one: Rinse mouth and take 2 tablets"]){
  expect(chart(s).best(completedUtterance),s).toBeUndefined();}
 const m=chart("Rinse mouth or take 2 tablets or wash hands").best(completedUtterance)!.value.members;
 expect(m.map(x=>x.administration?.quantity.value)).toEqual([undefined,2,undefined]);
 expect(new Set(m.map(x=>x.choice?.groupId)).size).toBe(1);expect(new Set(m.map(x=>x.choice?.branchId)).size).toBe(3);
});
it("does not multiply growing mixed lists or copy a drug's quantity into care",()=>{
 for(const n of [2,4,8,16,32]){
  const source=Array.from({length:n},(_,i)=>i%2?"take "+(i+1)+" tablets":"wash hands").join(" or ");
  const c=chart(source),m=c.best(completedUtterance)!.value.members;
  expect(m.map(x=>x.administration?.quantity.value)).toEqual(Array.from({length:n},(_,i)=>i%2?i+1:undefined));
  expect(new Set(m.map(x=>x.choice?.branchId)).size).toBe(n);
  expect(c.metrics.binaryAttempts).toBeLessThanOrEqual(5*n);
 }
});