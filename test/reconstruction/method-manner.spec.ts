import {it,expect} from "vitest";
import {AdviceArgumentRole,parseSig,formatSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages,nextDueDoses} from "../../src";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
const d="2027-01-04T00:00:00Z",env={from:d,orderedAt:d,timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function chart(s:string){const t=tokenize(s);return recognize({state:new ParserState(s,t),tokens:t,limit:t.length,dateSpans:[]});}
function wires(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
type W=ReturnType<typeof wires>[number];
function supply(w:W){try{return calculateTotalUnits({...env,dosage:w}).totalUnits;}catch(e){return (e as {code:string}).code;}}
function all(s:string,check:(w:W,l:string)=>void){for(const raw of wires(s)){check(raw,s);for(const locale of ["en","th"] as const){const l=formatSig(raw,"long",{locale,realizationMode:"normalized"});for(const w of wires(l,locale))check(w,l);}}}
it.each([
 ["Apply 1 g thinly to the wound once daily.","420162004",7],
 ["Apply a thin film around the wound, not into the wound, once daily.","420162004","missing-dose"],
 ["Spread a thick layer on the skin.","246703001","missing-dose"],
 ["Swallow 1 capsule whole at bedtime.","whole",7],
 ["Swallow whole.","whole","missing-dose"]
] as const)("retains the original method and its bound manner without a second medication: %s",(source,code,n)=>{
 all(source,(w,l)=>{const a=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
  const applied=a.find(r=>r.additionalInstructions?.some(i=>i.coding?.some(c=>c.code===code))||
    r.syntax?.instructionGraph?.actions?.some(f=>f.args.some(x=>x.role==="manner"&&x.coding?.code===code)));
  expect(applied?.method?.coding?.length,l).toBeGreaterThan(0);expect(supply(w),l).toBe(n);
  const amounts=a.flatMap(x=>x.amounts??[]);expect(amounts.map(x=>x.quantity.value),l).toEqual(n===7?[1]:[]);
  if(source.includes("not into")){expect(applied?.siteSpatialRelation?.relationCoding?.code,l).toBe("355648006");
   expect(a.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).some(f=>f.polarity==="negate"&&f.args.some(arg=>arg.role==="site")),l).toBe(true);}
 });
});
it.each(["Do not apply 2 g thinly to the wound. Take 1 tablet at noon.","Take 1 tablet at noon. Do not apply 2 g thinly to the wound."])("the signed original retains its amount, manner and site without affecting the other administration: %s",s=>{
 all(s,(w,l)=>{const a=importCanonicalCourse(w).stages.flatMap(st=>st.administrations),signed=a.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).find(f=>f.polarity==="negate"&&f.predicate.lemma==="apply");
  expect(signed?.args.find(x=>x.role==="amount")?.quantity?.value,l).toBe(2);
  expect(signed?.args.find(x=>x.role==="manner")?.coding?.code,l).toBe("420162004");
  expect(signed?.args.some(x=>x.role==="site"),l).toBe(true);
  expect(a.flatMap(x=>x.amounts??[]).map(x=>x.quantity.value),l).toEqual([1]);expect(supply(w),l).toBe(7);
 });
});
it("admits only the original head's licensed concept, not another predicate or a changed caller reading",()=>{
 for(const s of ["Take 2 tablets thinly.","Apply whole to the wound.","Swallow thinly.","Apply thinly thickly to the skin."]){
  const a=chart(s).best(completedUtterance)?.value.members;expect(a?.some(m=>m.selectedAction?.manner),s).toBeFalsy();}
 const p=parseSig("Apply thinly.",{instructionConceptMap:{thinly:{code:"unrelated",role:AdviceArgumentRole.Condition,display:"unrelated state"}}});
 expect(p.meta.canonical.course?.stages.flatMap(s=>s.administrations).some(a=>a.additionalInstructions?.some(i=>i.coding?.some(c=>c.code==="420162004")))).toBe(false);
 const m=chart("Apply 1 g thinly to the skin.").best(completedUtterance)!.value.members[0],a=m.selectedAction!;
 expect(m.administration!.owner).toBe(a.frame);expect(a.site!.actionOwner).toBe(a.frame);expect(a.frame.args).toContain(a.manner!.argument);
});

it.each([false,true])("keeps the original non-dosing manner and governed substance on the actual care predicate: negative=%s",negative=>{
 const source=negative?"Do not rinse thoroughly with water after use.":"Rinse thoroughly with water. Shake well after use.";
 all(source,(carrier,label)=>{
  const rows=importCanonicalCourse(carrier).stages.flatMap(s=>s.administrations),actions=rows.flatMap(x=>x.syntax?.instructionGraph?.actions??[]);
  const rinse=actions.find(f=>f.predicate.lemma==="rinse")!;
  expect(rinse,label).toBeDefined();expect(rinse.polarity==="negate",label).toBe(negative);
  expect(rinse.args.some(x=>x.role==="manner"&&x.coding?.code==="769407000"),label).toBe(true);
  expect(rinse.args.some(x=>x.role==="substance"&&x.relation==="with"),label).toBe(true);
  const actual=negative?rinse:actions.find(f=>f.predicate.lemma==="shake")!;
  expect(actual.args.some(x=>x.role==="activity"&&x.relation==="after"),label).toBe(true);
  expect(rows.flatMap(x=>x.amounts??[]),label).toEqual([]);expect(nextDueDoses(carrier,{...env,limit:2}),label).toEqual([]);
 });
});
it("keeps a truly measured sibling independent of the selected procedural site and manner",()=>{
 all("Wash the left eye gently. Take 2 tablets at noon.",(w,label)=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),care=rows.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.lemma==="wash")!;
  expect(care.args.some(a=>a.role==="site"&&a.coding?.code==="1290031003"),label).toBe(true);
  expect(care.args.some(a=>a.role==="manner"&&a.coding?.code==="418449005"),label).toBe(true);
  expect(rows.flatMap(x=>x.amounts??[]).map(a=>a.quantity.value),label).toEqual([2]);expect(supply(w),label).toBe(14);
 });
});
