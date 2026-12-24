import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,getMedicationInstructionAction,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages,type ParseOptions} from "../../src";
const t="2027-01-04T00:00:00Z",q={from:t,orderedAt:t,timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function wires(src:string,options?:ParseOptions){const p=parseSig(src,options);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
function check(src:string,options:ParseOptions|undefined,read:(v:ReturnType<typeof wires>[number])=>void){for(const w of wires(src,options)){read(w);for(const locale of ["en","th"])for(const v of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),{...options,locale}))read(v);}}
const originals=[
 ["Do not crush the tablet.",["crush"],"732936001",0],
 ["Take 1 tablet daily. Do not chew or crush the tablet.",["chew","crush"],"732936001",7],
 ["Do not split, crush, chew or halve the tablets. Take 1 tablet at noon.",["split","crush","chew","halve"],"732936001",7],
 ["Do not chew, crush, or swallow this tablet.",["chew","crush","swallow"],"732936001",0],
 ["ห้ามกลืนยาเม็ดของคุณ. รับประทานครั้งละ 1 เม็ด ตอนเที่ยง.",["swallow"],"732936001",7],
 ["Do not halve the capsule.",["halve"],"732937005",0],
 ["Take one tablet in the morning and two at bedtime. Do not chew or crush the tablet.",["chew","crush"],"732936001",21]
] as const;
it.each(originals)("selected physical Object is conserved under its actual signed action: %s",(src,codes,form,total)=>check(src,undefined,w=>{
 const ms=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),actions=ms.flatMap(m=>m.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate");
 expect(actions.map(a=>a.predicate.lemma)).toEqual(codes);const noun=actions[actions.length-1].args.find(a=>a.role==="object");expect(noun?.coding?.code).toBe(form);
 expect(actions.flatMap(a=>a.args).some(a=>a.role==="amount")).toBe(false);
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);expect(nextDueDoses(w,{...q,limit:1}).length).toBe(total?1:0);
}));
it("configured finite predicate selects the same registered Object and supplies no dose",()=>{
 const crimp={...getMedicationInstructionAction("crush")!,code:"crimp",display:"Crimp",aliases:["crimp"],i18n:{}};
 for(const w of wires("Do not crimp the tablet. Take 1 tablet daily.",{instructionActionMap:{crimp}})){
   const actions=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(m=>m.syntax?.instructionGraph?.actions??[]);
   expect(actions.find(a=>a.predicate.lemma==="crimp")).toMatchObject({polarity:"negate",args:[{role:"object",text:"the tablet",coding:{code:"732936001"}}]});
   expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(7);
 }
});
it("a separately quantified positive command cannot be inherited as an undosed physical Object",()=>check("Do not chew 1 tablet at 08:00. Take 1 tablet at noon.",undefined,w=>{
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(7);expect(nextDueDoses(w,{...q,limit:1})[0]).toMatch(/T12:00/);
 const signed=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(m=>m.syntax?.instructionGraph?.actions??[]).find(a=>a.polarity==="negate");
 expect(signed?.args.find(a=>a.role==="amount")?.quantity?.value).toBe(1);expect(signed?.args.find(a=>a.role==="time")?.normalized).toBe("08:00:00");
}));
