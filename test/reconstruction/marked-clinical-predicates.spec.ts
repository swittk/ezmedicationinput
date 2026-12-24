import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,evaluateMedicationCondition,nextDueDoses} from "../../src";
import type {MedicationCondition} from "../../src/types";
const from="2027-01-04T00:00:00Z",q={from,orderedAt:from,timeZone:"UTC",durationValue:1,durationUnit:"d" as const};
function wires(src:string,locale?:string){const p=parseSig(src,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
type Wire=ReturnType<typeof wires>[number];
function each(src:string,check:(v:Wire)=>void){for(const w of wires(src)){check(w);for(const locale of ["en","th"])for(const z of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(z);}}
function facts(c:MedicationCondition,index:Record<string,boolean>,actual:Record<string,boolean>={}):Record<string,boolean>{
 if(c.kind==="state")actual[c.name]=index[(c.wording?.aspect??"")+c.finding?.code]??false;
 else if(c.kind==="not")facts(c.condition,index,actual);
 else if(c.kind==="all"||c.kind==="any")for(const x of c.conditions)facts(x,index,actual);
 return actual;
}
const dose=(w:Wire,index:Record<string,boolean>)=>calculateTotalUnits({...q,dosage:w,evaluateCondition:c=>evaluateMedicationCondition(c,facts(c,index))}).totalUnits;
const n="422587007",h="25064002",d="404640003",f="386661006",p="22253000";
it.each(["Take 1 tablet at noon if nausea or if headache.","If nausea or if headache, take 1 tablet at noon.","รับประทานครั้งละ 1 เม็ด ตอนเที่ยง ถ้าคลื่นไส้หรือถ้าปวดศีรษะ."])("preserves both genuinely introduced conditions on the selected noon administration: %s",s=>each(s,w=>{
 expect(dose(w,{})).toBe(0);expect(dose(w,{[n]:true})).toBe(1);expect(dose(w,{[h]:true})).toBe(1);
 expect(nextDueDoses(w,{...q,limit:1,evaluateCondition:c=>evaluateMedicationCondition(c,facts(c,{[h]:true}))})[0]?.slice(11,16)).toBe("12:00");
}));
it("keeps an independently repeated marked consequent inside AND before OR",()=>each("Take 1 tablet daily if fever or if nausea and if pain.",w=>{
 for(const [values,expected] of [[{},0],[{[f]:true},1],[{[n]:true},0],[{[p]:true},0],[{[n]:true,[p]:true},1]] as const)
  expect(dose(w,values as Record<string,boolean>)).toBe(expected);
}));
it("a new IF closes the scope of the adjacent persistent finding without extending it to dizziness",()=>each("Take 1 tablet daily. Do not take if dizzy or if fever persists.",w=>{
 expect(dose(w,{})).toBe(1);expect(dose(w,{[d]:true})).toBe(0);expect(dose(w,{[f]:true})).toBe(1);expect(dose(w,{["persists"+f]:true})).toBe(0);
}));
it("two independent explicit conditions on opposite sides must both be satisfied",()=>each("If dizzy, take 1 tablet at noon if nauseated.",w=>{
 expect(dose(w,{})).toBe(0);expect(dose(w,{[n]:true})).toBe(0);expect(dose(w,{[d]:true})).toBe(0);expect(dose(w,{[n]:true,[d]:true})).toBe(1);
}));
it("omits a dose on either positive finding under a single genuine Unless",()=>each("Take 1 tab BID unless dizzy or nauseated.",w=>{
 expect(dose(w,{})).toBe(2);expect(dose(w,{[d]:true})).toBe(0);expect(dose(w,{[n]:true})).toBe(0);
}));
it("preserves the two individually negated operands without inferring another negative",()=>each("Take 1 tablet daily if no nausea and no headache.",w=>{
 expect(dose(w,{})).toBe(1);expect(dose(w,{[h]:true})).toBe(0);expect(dose(w,{[n]:true})).toBe(0);expect(dose(w,{[h]:true,[n]:true})).toBe(0);
}));
it.each(["Take 1 tablet daily if nausea or if zorbix.","If dizzy, take 1 tablet at noon if blorz."])("no known first finding authorizes an irreducible final constraint: %s",src=>each(src,w=>{
 expect(nextDueDoses(w,{...q,limit:1,evaluateCondition:()=>true})).toEqual([]);
}));

const rash="271807003",itch="418363000";
it.each(["Take 1 tablet at noon if pain and itching persist.","If pain and itching persist, take 1 tablet at noon.","Take 1 tablet at noon if pain and itching worsen."])("finite plural morphology selects every original finding, never their ordinary transient state: %s",src=>each(src,w=>{
 const a=src.includes("worsen")?"worsens":"persists";
 expect(dose(w,{[p]:true,[itch]:true})).toBe(0);expect(dose(w,{[a+p]:true,[itch]:true})).toBe(0);
 expect(dose(w,{[p]:true,[a+itch]:true})).toBe(0);expect(dose(w,{[a+p]:true,[a+itch]:true})).toBe(1);
}));
it("a shared plural predicate cannot cross the actual second IF or become a permanent withholding",()=>each("Take 1 tablet daily. Do not take if rash and if pain and itching persist.",w=>{
 const a="persists"+p,b="persists"+itch;
 expect(dose(w,{[rash]:true,[p]:true,[b]:true})).toBe(1);expect(dose(w,{[rash]:true,[a]:true,[itch]:true})).toBe(1);
 expect(dose(w,{[a]:true,[b]:true})).toBe(1);expect(dose(w,{[rash]:true,[a]:true,[b]:true})).toBe(0);
}));
