import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,nextDueDoses,AdviceArgumentRole as R} from "../../src";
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

it.each(["Apply 1 transdermal patch every Monday.","1 transdermal system every Monday.",
 "Apply 1 transdermal patch to the left arm every Monday."])("keeps the actual route of the physically qualified countable form: %s",raw=>{
 for(const w of cold(raw)){const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
   expect(rows).toHaveLength(1);const a=rows[0];
   expect(a.route?.coding?.[0]?.code).toBe("45890007");
   expect(a.schedule?.recurrence).toMatchObject({period:1,periodUnit:"wk",dayOfWeek:["mon"]});
   expect(a.amounts![0].quantity).toMatchObject({value:1,unit:"patch"});
   if(raw.includes("left arm"))expect(a.target?.coding?.length).toBeGreaterThan(0);
   expect(calculateTotalUnits({...days,durationValue:14,dosage:w})).toMatchObject({totalUnits:2,unit:"patch"});
 }
});
it("does not infer a form's route from its unit alone, a replacement, an explicit contrary route or another action",()=>{
 for(const [raw,o,unit,code] of [
   ["Apply 1 patch every Monday.",{},"patch",undefined],
   ["Apply 1 transdermal patch every Monday.",{unitMap:{"transdermal patch":"g"}},"g",undefined],
   ["Apply 1 transdermal patch every Monday.",{routeMap:{transdermal:"78421000"}},"patch",undefined],
   ["Apply 1 transdermal patch orally every Monday.",{},"patch","26643006"],
   ["Mix 1 transdermal patch. Take 2 tablets at noon.",{},"tab","26643006"]
 ] as const)for(const w of views(raw,o as ParseOptions)){
   const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
   expect(a).toHaveLength(1);expect(a[0].amounts![0].quantity?.unit).toBe(unit);
   expect(a[0].route?.coding?.[0]?.code).toBe(code);
 }
 for(const w of cold("Do not apply 1 transdermal patch daily.")){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   expect(rows.some(a=>a.amounts?.length)).toBe(false);expect(nextDueDoses(w,{...days,limit:2})).toEqual([]);
 }
});
