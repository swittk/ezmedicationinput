import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits} from "../../src";
const wires=(t:string,locale?:string)=>{const p=parseSig(t,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);};
const rows=(w:ReturnType<typeof wires>[number])=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
it.each([["Take 5 mL of syrup twice daily","syrup",20],["Take 1 tablet of Panadol twice daily","Panadol",4],["Use Zorbix 1 tablet every 8 hours","Zorbix",6],["Take Zorbix at 18:00","Zorbix",undefined]] as const)(
 "preserves the original named medication without inventing a code, an amount, or a second drug: %s",(s,entity,total)=>{
  const original=wires(s),labels=new Map<string,string>();
  for(const w of original)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);
  for(const w of [...original,...[...labels].flatMap(([t,l])=>wires(t,l))]){const all=rows(w),owned=all.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).flatMap(f=>f.args).find(a=>a.role==="theme"&&a.text===entity);
    expect(owned,JSON.stringify(w).slice(0,250)).toBeDefined();expect(owned?.coding?.code).toBeUndefined();
    if(total===undefined)expect(all.filter(a=>a.amounts?.length)).toHaveLength(0);
    else expect(calculateTotalUnits({dosage:w,from:"2027-01-04",orderedAt:"2027-01-04",timeZone:"UTC",durationValue:2,durationUnit:"d"}).totalUnits).toBe(total);
  }
});
it("keeps the original named drug beside a true rate; a material, package, or free unknown tail cannot become that drug",()=>{
 for(const w of wires("Infuse dopamine at 5 mcg/kg/min IV")){
   const all=rows(w);expect(all.some(x=>x.syntax?.instructionGraph?.actions?.some(f=>f.args.some(n=>n.role==="theme"&&n.text==="dopamine"&&!n.coding)))).toBe(true);
   expect(all[0].amounts?.[0].rate).toMatchObject({value:5,unit:"ug/kg/min"});
 }
 for(const s of ["Take 1 tablet of water at noon","Take 1 tablet thanks","Drink water","Mix 30 mL water"])for(const w of wires(s))
  expect(rows(w).some(m=>m.syntax?.instructionGraph?.actions?.some(f=>f.args.some(n=>n.role==="theme"&&["water","thanks"].includes(n.text))))).toBe(false);
});
