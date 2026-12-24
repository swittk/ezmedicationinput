import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits} from "../../src";
const wires=(t:string,locale?:string)=>{const p=parseSig(t,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);};
const rows=(w:ReturnType<typeof wires>[number])=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
it.each([["Take 5 mL of syrup twice daily","syrup",20],["Take 1 tablet of Panadol twice daily","Panadol",4],["Use Zorbix 1 tablet every 8 hours","Zorbix",6],["Take Zorbix at 18:00","Zorbix",undefined]] as const)(
 "preserves the original product role without inventing a code, an amount, or a second drug: %s",(s,entity,total)=>{
  const original=wires(s),labels=new Map<string,string>();
  for(const w of original)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);
  for(const w of [...original,...[...labels].flatMap(([t,l])=>wires(t,l))]){const all=rows(w),actions=all.flatMap(x=>x.syntax?.instructionGraph?.actions??[]);
    if(entity==="syrup"){
      const f=actions.filter(f=>f.predicate.lemma==="take");expect(f).toHaveLength(1);
      expect(f[0].args.filter(a=>a.role==="material")).toMatchObject([{conceptId:"syrup",coding:{system:"urn:ezmedicationinput:CodeSystem:medication-instruction-concept",code:"syrup"}}]);
      expect(f[0].args.some(a=>a.role==="theme")).toBe(false);
      expect(all.flatMap(a=>a.amounts??[]).map(a=>a.quantity)).toMatchObject([{value:5,unit:"mL"}]);
    }else{
      const owned=actions.flatMap(f=>f.args).filter(a=>a.role==="theme"&&a.text===entity);
      expect(owned).toHaveLength(1);expect(owned[0].coding?.code).toBeUndefined();
    }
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
it("retains a registered pharmaceutical form as the authored product, not a dose or prepared antecedent",()=>{
 const period={from:"2027-01-04",orderedAt:"2027-01-04",timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
 function reopened(source:string){const raw=wires(source),f=new Map<string,string>();for(const d of raw)for(const lang of ["en","th"])f.set(formatSig(d,"long",{locale:lang,realizationMode:"normalized"}),lang);return [...raw,...Array.from(f,([s,l])=>wires(s,l)).flat()];}
 for(const [source,form,code] of [["Apply cream every other day to the face","cream","385099005"],["Apply the ointment to the face every other day","ointment","385101003"]] as const)
  for(const w of reopened(source)){
   const a=rows(w).find(x=>x.method?.coding?.some(c=>c.code==="738991002"))!;
   expect(a?.target?.coding?.[0]?.code).toBe("89545001");
   expect(a.schedule?.recurrence).toMatchObject({period:2,periodUnit:"d"});
   const argument=a.syntax?.instructionGraph?.actions.find(f=>f.predicate.lemma==="apply")?.args.find(n=>n.conceptId===form);
   expect(argument?.role).toBe("material");expect(argument?.coding?.code).toBe(code);expect(a.amounts?.length??0).toBe(0);
   try {calculateTotalUnits({...period,dosage:w});throw new Error("expected missing-dose");} catch(e){expect(e).toMatchObject({code:"missing-dose"});}
  }
 for(const w of reopened("Mix 1 sachet then apply gel at noon")){
   const all=rows(w),actions=all.flatMap(m=>m.syntax?.instructionGraph?.actions??[]);
   expect(actions.some(f=>f.predicate.lemma==="mix")).toBe(true);
   expect(actions.some(f=>f.predicate.lemma==="apply"&&f.args.some(a=>a.conceptId==="gel"))).toBe(true);
   expect(all.some(m=>m.amounts?.length)).toBe(false);
 }
 for(const w of reopened("Apply 1 cm of ointment at noon"))expect(calculateTotalUnits({...period,dosage:w}).totalUnits).toBe(7);
});
