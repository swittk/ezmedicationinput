import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,AdviceArgumentRole as R} from "../../src";
const days={orderedAt:"2027-01-04",from:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
function wires(s:string,locale?:string){const x=parseSig(s,{locale});return [x.meta.canonical.course!,x.fhir,x.fhirNext,toFhirR5Dosages(x.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
function verify(s:string){const raw=wires(s),labels=new Map<string,string>();for(const w of raw)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);return [...raw,...Array.from(labels,([str,locale])=>wires(str,locale)).flat()];}
it.each([["Shake bottle well then give 5 mL orally twice daily",20,"thoroughly"],["Shake the bottle gently before use",0,"gently"],
 ["Do not shake the bottle well. Take 1 tablet at noon.",2,"thoroughly"]] as const)("retains positive or inhibited container, local manner and real medication independently: %s",(s,total,manner)=>{
 for(const w of verify(s)){const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),f=a.flatMap(m=>m.syntax?.instructionGraph?.actions??[]).find(x=>x.predicate.lemma==="shake");
  expect(f?.args.some(a=>a.role===R.Container&&a.conceptId==="bottle")).toBe(true);expect(f?.args.some(a=>a.role===R.Manner&&a.conceptId===manner)).toBe(true);
  if(s.includes("before use"))expect(f?.args.some(a=>a.role===R.Activity&&a.relation==="before")).toBe(true);
  if(s.startsWith("Do not"))expect(f?.polarity).toBe("negate");
  expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(total);
 }
});
it("keeps the authored unknown Object and local one-minute Duration with their original pressure procedure without borrowing the eye dose",()=>{
 for(const w of verify("Instill one drop OU every morning and press nasolacrimal duct for one minute")){
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),f=a.flatMap(m=>m.syntax?.instructionGraph?.actions??[]).find(x=>x.predicate.lemma==="press");
  expect(f?.args.some(a=>a.role===R.Object&&a.text.toLowerCase()==="nasolacrimal duct"&&!a.coding?.code)).toBe(true);
  expect(f?.args.find(a=>a.role===R.Duration)?.quantity?.value).toBe(1);
  expect(a.filter(m=>m.amounts?.length)).toHaveLength(1);expect(a.find(m=>m.amounts?.length)?.target?.coding?.[0]?.code).toBe("40638003");
  expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(4);
 }
});
it("retains an uncomplemented Shake's compositional modifier, without demoting known medication or contact to a Container",()=>{
 for(const w of verify("Shake well")){const fs=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(m=>m.syntax?.instructionGraph?.actions??[]);
  expect(fs.find(f=>f.predicate.lemma==="shake")?.args.some(n=>n.role===R.Manner&&n.conceptId==="thoroughly")).toBe(true);}
 for(const s of ["Shake doctor","Shake 1 tablet","Press bottle for one minute. Take Zorbix."])for(const w of wires(s))
  expect(importCanonicalCourse(w).stages.flatMap(x=>x.administrations).some(a=>a.amounts?.length)).toBe(false);
});
