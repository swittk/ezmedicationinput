import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,AdviceArgumentRole as R} from "../../src";
import type {ParseOptions} from "../../src";
const days={orderedAt:"2027-01-04",from:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
function views(s:string,options?:ParseOptions){
 const p=parseSig(s,options);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);
}
function cold(s:string,o?:ParseOptions){
 const w=views(s,o),labels=new Map<string,string>();
 for(const row of w)for(const locale of ["en","th"])labels.set(formatSig(row,"long",{locale,realizationMode:"normalized"}),locale);
 return [...w,...Array.from(labels,([text,locale])=>views(text,{...o,locale})).flat()];
}
it.each([["Wash and dry area then apply 1 g of cream twice daily","cream","385099005","g",4],
 ["Use 1 application of cream per vagina daily for 7 days","cream","385099005","application",2],
 ["ทาขี้ผึ้ง 2 กรัม วันละ 2 ครั้ง","ointment","385101003","g",8],
 ["Apply 1 g of gel at noon","gel","385100002","g",2]] as const)("retains original product, owned physical dose and independently authored peers: %s",(s,product,coding,unit,total)=>{
 for(const wire of cold(s)){
  const meds=importCanonicalCourse(wire).stages.flatMap(stage=>stage.administrations),a=meds.find(m=>m.amounts?.length)!;
  expect(a.amounts?.[0].quantity?.unit).toBe(unit);
  const frames=meds.flatMap(m=>m.syntax?.instructionGraph?.actions??[]),owner=frames.find(f=>f.args.some(arg=>arg.role===R.Material&&arg.conceptId===product&&arg.coding?.code===coding));
  expect(owner,product).toBeDefined();expect(owner!.args.find(arg=>arg.role===R.Amount)?.quantity?.unit).toBe(unit);
  if(s.startsWith("Wash"))for(const verb of ["wash","dry","apply"])expect(frames.some(f=>f.predicate.lemma===verb)).toBe(true);
  if(unit==="application")expect(a.route?.coding?.[0].code).toBe("16857009");
  expect(calculateTotalUnits({...days,dosage:wire}).totalUnits).toBe(total);
 }
});
it("does not turn nominally measured dietary material, a warning or a caller's other sense into a standing product",()=>{
 const custom:ParseOptions={instructionConceptMap:{salve:{code:"ward-salve",role:R.Material,display:"salve",coding:{system:"urn:clinic",code:"p"},measuredProductForm:true}}};
 for(const wire of views("Apply 2 g of salve daily",custom)){
  const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);expect(rows.some(a=>a.syntax?.instructionGraph?.actions?.some(f=>f.args.some(n=>n.coding?.code==="p")))).toBe(true);
  expect(calculateTotalUnits({...days,dosage:wire}).totalUnits).toBe(4);
 }
 for(const [s,options] of [["Use 2 mL of water daily",undefined],["Do not apply 1 g of cream",undefined],["Mix 1 g of gel",undefined],
  ["Apply 1 g of cream every morning",{instructionConceptMap:{cream:{code:"conditioning-rinse",display:"cream",role:R.Substance}}}]] as const)
  for(const w of views(s,options))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(a=>a.amounts?.length),s).toBe(false);
});

it.each([
 "Apply 1 centimetre of ointment inside right lower eyelid twice daily",
 "Apply ointment 1 cm inside the right lower eyelid twice daily",
 "ทาขี้ผึ้ง 1 ซม. วันละ 2 ครั้ง ในเปลือกตาล่างขวา"
])("a real product licenses length as its dose, without borrowing the size of a landmark: %s",s=>{
 for(const w of cold(s)){
  const a=importCanonicalCourse(w).stages.flatMap(v=>v.administrations).find(v=>v.amounts?.length)!;
  expect(a.amounts[0].quantity).toMatchObject({value:1,unit:"cm line"});
  expect(a.route?.coding?.[0]?.code).toBe("54485002");expect(a.siteSpatialRelation?.relationText).toBe("inside");
  expect(a.siteSpatialRelation?.targetText).toMatch(/right lower eyelid/);
  expect(a.syntax?.instructionGraph?.actions.some(f=>f.args.some(n=>n.conceptId==="ointment"))).toBe(true);
  expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(4);
 }
});
it("does not turn an unattached distance, wound size, water or arbitrary drug wording into a length of medicine",()=>{
 for(const s of ["2 cm daily","2 cm wound daily","Apply 1 cm of water daily","Apply 1 cm of Zorbix daily"])
  for(const w of views(s))expect(importCanonicalCourse(w).stages.flatMap(v=>v.administrations).some(v=>v.amounts?.length),s).toBe(false);
 const custom={unitMap:{cm:"mL"}};
 for(const w of views("Apply 1 cm of ointment at noon",custom))expect(importCanonicalCourse(w).stages.flatMap(v=>v.administrations).find(v=>v.amounts?.length)?.amounts[0].quantity?.unit).toBe("mL");
});
