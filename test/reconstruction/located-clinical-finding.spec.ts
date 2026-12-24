import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDoses,evaluateMedicationCondition,calculateTotalUnits} from "../../src";
const from="2027-01-04T00:00:00Z",query={from,orderedAt:from,timeZone:"UTC",limit:1};
function views(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
type Wire=ReturnType<typeof views>[number];
function detached(source:string,check:(wire:Wire)=>void){for(const raw of views(parseSig(source))){check(raw);for(const locale of ["en","th"])for(const wire of views(parseSig(formatSig(raw,"long",{locale,realizationMode:"normalized"}),{locale})))check(wire);}}
const affected="1290031003",treated="1290032005";
it.each([[affected,treated,"left","right"],[treated,affected,"right","left"]])("retains the finding’s actual site independently of the treated eye: %s",(symptomSite,applicationSite,eye,drugEye)=>{
 let originalName:string|undefined;
 detached("Instill 1 drop in the "+drugEye+" eye at noon if you have itching in the "+eye+" eye.",w=>{
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(x=>x.amounts?.[0]?.quantity?.value===1)!;
  expect(a.target?.coding?.[0]?.code).toBe(applicationSite);
  const c=a.predicate;expect(c?.kind).toBe("state");if(c?.kind!=="state")throw Error("missing clinical site");
  expect(c.finding?.code).toBe("418363000:363698007="+symptomSite);
  expect(c.wording?.components?.map(x=>x.coding?.code)).toEqual(["418363000",symptomSite]);
  originalName??=c.name;expect(c.name).toBe(originalName);
  const due=(state:Record<string,boolean>)=>nextDueDoses(w,{...query,evaluateCondition:p=>evaluateMedicationCondition(p,state)});
  expect(due({itching:true,[originalName]:false})).toEqual([]);expect(due({[originalName]:true})[0]?.slice(11,16)).toBe("12:00");
 });
});
it("retains the same anatomical complement of an actual patient indication without converting it to a scheduled guard",()=>detached("Take 1 tablet at noon as needed for pain in the left eye.",w=>{
 const m=importCanonicalCourse(w).stages[0].administrations[0];expect(m.amounts[0]?.quantity?.value).toBe(1);expect(m.asNeeded).toBe(true);expect(m.predicate).toBeUndefined();
 expect(m.syntax?.prn?.reasons?.[0]?.coding?.code).toBe("22253000:363698007="+affected);
 expect(calculateTotalUnits({...query,dosage:w,durationValue:2,durationUnit:"d"})).toMatchObject({totalUnits:2,quantityKind:"maximum"});
}));
it("a graded, located, persisting state must not be evaluated as ordinary pain or as ungraded knee pain",()=>{
 let owner:string|undefined;
 detached("Take 1 tablet at noon if severe pain in the left knee persists.",w=>{
 const m=importCanonicalCourse(w).stages[0].administrations[0],c=m.predicate;if(c?.kind!=="state")throw Error("lost predicate");
 owner??=c.name;expect(c.name).toBe(owner);expect(c.wording?.aspect).toBe("persists");expect(c.wording?.components).toHaveLength(3);
 expect(c.finding?.code).toBe("22253000:363698007=82169009");expect(evaluateMedicationCondition(c,{pain:true,[c.name]:false})).toBe(false);
 });});
it("does not issue a medication visit from a known finding with an unresolved local location",()=>detached("Take 1 tablet at noon if pain in the blorz.",w=>{
 expect(nextDueDoses(w,{...query,evaluateCondition:()=>true})).toEqual([]);
}));

it("a true headless oral prescription does not acquire the location of its patient indication on fresh labels",()=>detached("1 tab PO PRN pain at left knee",w=>{
 const m=importCanonicalCourse(w).stages[0].administrations[0];expect(m.target).toBeUndefined();expect(m.asNeeded).toBe(true);
 expect(m.amounts[0]?.quantity?.value).toBe(1);expect(m.syntax?.prn?.reasons?.[0]?.coding?.code).toBe("22253000:363698007=82169009");
}));
it("a directional destination belongs to the application, not the nearby reason",()=>detached("Apply 1 g as needed for pain to the wound.",w=>{
 const m=importCanonicalCourse(w).stages[0].administrations[0];expect(m.target).toBeDefined();expect(m.amounts[0]?.quantity?.value).toBe(1);expect(m.asNeeded).toBe(true);
 expect(m.syntax?.prn?.reasons?.[0]?.coding?.code).toBe("22253000");
}));
