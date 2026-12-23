import {expect,it} from "vitest";
import {nextDueDoses,parseSig,formatSig,calculateTotalUnits,toFhirR5Dosages} from "../../src";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
const c=(text:string)=>{const tokens=tokenize(text,{});return recognize({state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]});};
it("keeps two actual measured owners under shared AND and OR without licensing a procedure or non-medical instruction",()=>{
 const and=c("Take 1 tablet at noon and take 2 tablets at bedtime").best(completedUtterance)?.value;
 expect(and?.members.map(m=>m.administration?.quantity.value)).toEqual([1,2]);expect(and?.members.every(m=>!m.choice)).toBe(true);
 const or=c("Choose one: Take 1 tablet at noon or take 2 tablets at bedtime").best(completedUtterance)?.value;
 expect(or?.members.map(m=>m.administration?.quantity.value)).toEqual([1,2]);expect(or!.members[0].choice!.groupId).toBe(or!.members[1].choice!.groupId);expect(or!.members[0].choice!.branchId).not.toBe(or!.members[1].choice!.branchId);
 for(const text of ["Choose one: Take 1 tablet and take 2 tablets","Wash hands or take 2 tablets","Take 1 tablet or wash hands"])
  expect(c(text).best(completedUtterance)).toBeUndefined();
});
it("keeps nested right-hand parentheses from flattening into a different positive composition",()=>{
 const p=c("Take 1 tablet or (take 2 tablets and take 3 tablets)").best(completedUtterance)?.value;
 expect(p).toBeUndefined(); // no certified nested term yet; do not silently flatten it
});
it("does not reopen a flat growing group at every interior position",()=>{
 const seen=[];for(const n of [2,4,8,16,32]){const text=Array.from({length:n},(_,i)=>"take "+(i+1)+" tablets at noon").join(" and ");
 const g=c(text),m=g.best(completedUtterance)!.value.members;expect(m.map(x=>x.administration!.quantity.value)).toEqual(Array.from({length:n},(_,i)=>i+1));seen.push(g.metrics.binaryAttempts);}
 for(let i=1;i<seen.length;i++)expect(seen[i]).toBeLessThan(seen[i-1]*2.4);
});

it.each([["and","at 08:00",[6]],["or","at 08:00",[2,4]],["and","at bedtime",[6]],["or","at bedtime",[2,4]]] as const)("public carriers and independently parsed normalized English/Thai preserve actual recipient alternatives: %s %s",(operator,rightTime,supplies)=>{
 const raw=parseSig("Take 1 tablet at noon "+operator+" take 2 tablets "+rightTime),e={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
 const check=(p:typeof raw)=>{
  const stages=p.meta.canonical.course!.stages,rr=stages.reduce((acc,x)=>acc.concat(x.administrations),[] as typeof stages[number]["administrations"]);
  const options=operator==="and"?[{}]:rr.map(m=>({alternativeChoices:{[m.choice!.groupId]:m.choice!.branchId}}));
  expect(options).toHaveLength(supplies.length);
  for(let i=0;i<options.length;i++)for(const d of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
    expect(calculateTotalUnits({...e,...options[i],dosage:d}).totalUnits).toBe(supplies[i]);
    expect(nextDueDoses(d,{...e,...options[i]}).length).toBe(2);
  }};
 check(raw);for(const wire of [raw.meta.canonical.course!,raw.fhir,raw.fhirNext,toFhirR5Dosages(raw.fhirNext)])for(const locale of ["en","th"] as const){
  const label=formatSig(wire,"long",{locale,realizationMode:"normalized"});const p=parseSig(label,{locale});check(p);
 }
});

it("applies the same local group after a true hard boundary and does not consume the unrelated prior member",()=>{
 const p=c("Take 3 tablets at 18:00; take 1 tablet at noon or take 2 tablets at 08:00").best(completedUtterance)!.value;
 expect(p.members.map(m=>m.administration!.quantity.value)).toEqual([3,1,2]);
 expect(p.members[0].choice).toBeUndefined();expect(p.members[1].choice!.groupId).toBe(p.members[2].choice!.groupId);
});
