import {expect,it} from "vitest";
import {nextDueDoses,parseSig,formatSig,calculateTotalUnits,toFhirR5Dosages} from "../../src";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
const c=(text:string)=>{const tokens=tokenize(text,{});return recognize({state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]});};
it("keeps two actual measured owners and does not satisfy an explicit choice with mandatory conjunction or unknown text",()=>{
 const and=c("Take 1 tablet at noon and take 2 tablets at bedtime").best(completedUtterance)?.value;
 expect(and?.members.map(m=>m.administration?.quantity.value)).toEqual([1,2]);expect(and?.members.every(m=>!m.choice)).toBe(true);
 const or=c("Choose one: Take 1 tablet at noon or take 2 tablets at bedtime").best(completedUtterance)?.value;
 expect(or?.members.map(m=>m.administration?.quantity.value)).toEqual([1,2]);expect(or!.members[0].choice!.groupId).toBe(or!.members[1].choice!.groupId);expect(or!.members[0].choice!.branchId).not.toBe(or!.members[1].choice!.branchId);
 for(const text of ["Choose one: Take 1 tablet and take 2 tablets","Choose one: Wash hands and take 2 tablets","Take 1 tablet or nonsense"])
  expect(c(text).best(completedUtterance)).toBeUndefined();
});
it("preserves nested right-hand parentheses as one true exclusive operand",()=>{
 const p=c("Take 1 tablet or (take 2 tablets and take 3 tablets)").best(completedUtterance)?.value;
 expect(p?.members.map(m=>m.administration!.quantity.value)).toEqual([1,2,3]);
 expect(p!.members[1].choice).toEqual(p!.members[2].choice);expect(p!.members[0].choice).not.toEqual(p!.members[1].choice);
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

it("preserves two recipients sharing one chosen branch through own comma/semicolon labels and the alternate opposite reading",()=>{
 const src="Take 1 tablet at noon or (take 2 tablets at 08:00 and take 3 tablets at bedtime)";
 const settings={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
 const check=(p:ReturnType<typeof parseSig>)=>{
   const members=p.meta.canonical.course!.stages[0].administrations;
   expect(members.map(m=>m.amounts[0].quantity?.value)).toEqual([1,2,3]);
   expect(members[1].choice).toEqual(members[2].choice);expect(members[1].choice).not.toEqual(members[0].choice);
   for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])for(const i of [0,1]){
    const a=members[i].choice!,args={...settings,alternativeChoices:{[a.groupId]:a.branchId}};
    expect(calculateTotalUnits({...args,dosage:w}).totalUnits).toBe(i===0?2:10);
    const due=nextDueDoses(w,args);expect(due.length).toBe(2);
   }
 };
 const p=parseSig(src);check(p);
 for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])for(const locale of ["en","th"] as const){
   const label=formatSig(w,"long",{locale,realizationMode:"normalized"});check(parseSig(label,{locale}));
 }
 const opposite=c("(take 1 tablet at noon or take 2 tablets at 08:00) and take 3 tablets at bedtime").best(completedUtterance)!.value;
 expect(opposite.members[1].choice).not.toEqual(opposite.members[0].choice);expect(opposite.members[2].choice).toBeUndefined();
});
it("does not copy each nested ancestor into a new active candidate",()=>{
 const counts=[];for(const n of [2,4,8,16,32]){let text="take "+n+" tablets at noon";for(let i=n-1;i>=1;i--)text="take "+i+" tablets at noon "+(i%2?"or":"and")+" ("+text+")";
  const g=c(text);expect(g.best(completedUtterance)?.value.members.length).toBe(n);counts.push(g.metrics.binaryAttempts);
 }for(let i=1;i<counts.length;i++)expect(counts[i]).toBeLessThan(counts[i-1]*2.7);
});

it("packs a local unit obligation without replaying the prefix or losing earlier amounts",()=>{
 const counts:number[]=[];
 for(const n of [2,4,8,16,32,64]){
  const source="Take 1 tablet at 08:00"+Array.from({length:n-1},(_,i)=>" and "+(i+2)+" at 20:00").join("");
  const g=c(source),m=g.best(completedUtterance)!.value.members;
  expect(m.map(x=>x.administration!.quantity.value)).toEqual(Array.from({length:n},(_,i)=>i+1));
  expect(m.slice(1).every(x=>!!x.administration?.nominal&&!x.selectedAction)).toBe(true);
  counts.push(g.metrics.binaryAttempts);
 }
 for(let i=1;i<counts.length;i++)expect(counts[i]).toBeLessThan(counts[i-1]*2.4);
});
