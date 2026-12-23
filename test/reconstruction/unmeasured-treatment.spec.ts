import {it,expect} from "vitest";
import {AdviceArgumentRole,parseSig,formatSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages} from "../../src";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";
const d="2027-01-04T00:00:00Z",env={from:d,orderedAt:d,timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
function chart(s:string){const tokens=tokenize(s);return recognize.withSourceCertificate({state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]});}
const wires=(s:string,locale?:"en"|"th")=>{const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(x=>structuredClone(x));};
function supply(w:ReturnType<typeof wires>[number]){try{return calculateTotalUnits({...env,dosage:w}).totalUnits;}catch(e){return (e as {code:string}).code;}}
it.each([["Instill into left eye.","1290031003",undefined],["Apply to skin twice daily.","181469002",2],
 ["Apply around wound once daily.","around",1],["If dizzy, apply to skin twice daily.","181469002",2]])(
 "preserves a positively prescribed but unquantified method, anatomical target and its own modifiers: %s",(s,site,freq)=>{
 const ch=chart(s as string),m=ch.best(completedUtterance)!.value.members[0],a=m.selectedAction!;
 expect(ch.sourceCertificate?.supported).toBe(true);expect(m.administration).toBeUndefined();expect(a.method!.actionOwner).toBe(a.frame);
 expect(m.synsem.valence.site!.actionOwner).toBe(a.frame);expect(m.synsem.valence.site!.attachmentClass).toBe("administration");
 expect(m.synsem.valence.instructionOnlyActions?.length??0).toBe(0);
 function check(w:ReturnType<typeof wires>[number],l:string){const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.flatMap(a=>a.amounts??[]),l).toHaveLength(0);expect(supply(w),l).toBe("missing-dose");
  const selected=rows.find(a=>site==="around"?a.siteSpatialRelation?.relationCoding?.code==="355648006":a.target?.coding?.some(c=>c.code===site))!;
  expect(selected?.method?.coding?.length,l).toBeGreaterThan(0);expect(selected.schedule?.recurrence?.frequency,l).toBe(freq);
  if((s as string).startsWith("If dizzy"))expect(selected.predicate,l).toMatchObject({kind:"state",finding:{code:"404640003"}});
 }
 for(const w of wires(s as string)){check(w,s as string);for(const locale of ["en","th"] as const){const l=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const f of wires(l,locale))check(f,l);}}
});
it("separates absent required amount from real nonmedication care and from an actual independent prescription",()=>{
 for(const s of ["Wash both eyes.","Do not instill into right eye."])for(const w of wires(s))expect(supply(w)).toBe(0);
 for(const s of ["Instill into the left eye. Take 1 tablet at noon.","Take 1 tablet at noon. Instill into the left eye."]){
  const r=chart(s).best(completedUtterance)!.value.members;
  expect(r.filter(m=>m.administration).map(m=>m.administration!.quantity.value)).toEqual([1]);
  for(const w of wires(s)){const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(a.flatMap(m=>m.amounts?.map(x=>x.quantity.value)??[])).toEqual([1]);}}
 const forbidden=chart("Take into left eye at noon.").best(completedUtterance)?.value;
 expect(forbidden?.members.some(m=>m.synsem.valence.site?.actionOwner)).toBeFalsy();
});
it("an original product noun can complete a medication Theme but cannot supply a numeric dose or escape a caller's role override",()=>{
 const s="Instill the medication in the left eye.",r=chart(s).best(completedUtterance)!.value.members[0];expect(r.selectedAction!.frame.args.some(a=>a.role==="theme"&&a.conceptId==="product")).toBe(true);
 const p=parseSig(s,{instructionConceptMap:{"medication":{code:"new-unrelated-observation",role:AdviceArgumentRole.Condition,display:"not a product"}}});
 expect(p.meta.canonical.course!.stages.flatMap(st=>st.administrations).some(a=>a.target?.coding?.some(c=>c.code==="1290031003")&&a.method?.coding?.length)).toBe(false);
});

it("a real drug Theme and its governed water are different arguments; a second bare substance cannot replace the drug",()=>{
 for(const [s,total,expected] of [["Drink the medication with water.","missing-dose",true],["Drink water.",0,false]] as const){
  for(const w of wires(s))for(const l of [s,...(["en","th"] as const).map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))])for(const f of wires(l)){
   const rows=importCanonicalCourse(f).stages.flatMap(st=>st.administrations),act=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="drink")!;
   expect(act.args.some(a=>a.role==="theme"&&a.conceptId==="product"),l).toBe(expected);
   expect(act.args.some(a=>a.role==="substance"&&a.conceptId==="water"&&(expected?a.relation==="with":a.relation===undefined)),l).toBe(true);
   expect(supply(f),l).toBe(total);
  }
 }
 const wrong=chart("Drink the medication water.").best(completedUtterance)?.value;
 expect(wrong?.members.some(m=>m.selectedAction?.frame.args.some(a=>a.conceptId==="product")&&m.selectedAction.frame.args.some(a=>a.conceptId==="water"))).toBeFalsy();
});
