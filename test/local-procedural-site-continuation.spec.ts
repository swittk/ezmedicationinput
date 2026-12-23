import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../src";

const window={from:"2027-01-01T00:00:00Z",orderedAt:"2027-01-01T00:00:00Z",timeZone:"UTC",limit:7};
function readings(p:ReturnType<typeof parseSig>){
  return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>{
    const wire=structuredClone(w);
    return {wire,rows:importCanonicalCourse(wire).stages.flatMap(s=>s.administrations)};
  });
}
type View=ReturnType<typeof readings>[number];
function checkPreparation({rows}:View,lemmas:readonly string[],siteAliases:readonly string[]){
  const frames=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
  const prep=frames.filter(a=>lemmas.includes(a.predicate.lemma));
  expect(prep.map(a=>a.predicate.lemma)).toEqual(lemmas);
  expect(prep[0].args.some(a=>a.role==="site"&&[a.text,a.normalized,a.conceptId].some(v=>typeof v==="string"&&siteAliases.includes(v)))).toBe(true);
}
function checkTreatment({wire,rows}:View,targets:readonly string[]|undefined){
  const measured=rows.filter(r=>r.amounts?.length);
  expect(measured.flatMap(r=>r.amounts!)).toMatchObject([{quantity:{value:1,unit:"g"}}]);
  const recipient=measured[0];
  if(targets)expect(targets).toContain(recipient.target?.text);else expect(recipient.target).toBeUndefined();
  expect(recipient.schedule?.recurrence).toMatchObject({frequency:1,period:1,periodUnit:"d"});
  expect(calculateTotalUnits({dosage:wire,...window,durationValue:7,durationUnit:"d"})).toMatchObject({totalUnits:7,unit:"g"});
  expect(nextDueDoses(wire,window).map(d=>d.slice(0,10))).toEqual([1,2,3,4,5,6,7].map(i=>"2027-01-0"+i));
}
it.each([
  ["Clean wound and dry then apply 1 g daily", "wound", "wound", ["clean", "dry"]],
  ["Clean wound and pat dry. Apply 1 g daily", "wound", "wound", ["clean", "dry"]],
  ["Clean hands and dry then apply 1 g daily", "hands", undefined, ["clean", "dry"]],
  ["Clean wound and dry then apply 1 g to right elbow daily", "wound", "right elbow", ["clean", "dry"]],
  ["Clean wound and dry and rinse then apply 1 g daily", "wound", "wound", ["clean", "dry", "rinse"]],
  ["ล้างแผลและซับให้แห้ง แล้วทา 1 กรัม วันละครั้ง", "แผล", "wound", ["wash", "dry"]],
] as const)("retains original preparation Actions and the independent 1 g dose: %s", (source, site, target, actions) => {
  for(const v of readings(parseSig(source))){checkPreparation(v,actions,[site]);checkTreatment(v,target?[target]:undefined);}
  if(source==="Clean wound and pat dry. Apply 1 g daily"){
    const raw=parseSig(source);
    for(const locale of ["en","th"] as const){
      const text=formatSig(structuredClone(raw.fhirNext),"long",{locale,realizationMode:"normalized"});
      for(const v of readings(parseSig(text,{locale}))){checkPreparation(v,["clean","dry"],["wound","แผล"]);checkTreatment(v,["wound","แผล"]);}
    }
  }
});

it("a completed preparation conjunct alone does not manufacture a medication dose",()=>{
  for(const v of readings(parseSig("Clean wound and dry."))){
    checkPreparation(v,["clean","dry"],["wound"]);
    expect(v.rows.flatMap(r=>r.amounts??[])).toEqual([]);
    expect(nextDueDoses(v.wire,window)).toEqual([]);
  }
});
it.each([false,true])("requires an affirmative provider treatment locus to share it (%s)",treatmentLocus=>{
  const options={siteCodeMap:{"clinic zone":{text:"clinic region",treatmentLocus,routeHint:"6064005"}}};
  for(const [source,required] of [
    ["Clean clinic zone and dry then apply 1 g daily",true],
    ["Clean clinic zone and pat dry. Apply 1 g daily.",true],
    ["Clean clinic zone or pat dry. Apply 1 g daily.",false]
  ] as const)for(const v of readings(parseSig(source,options))){
    checkPreparation(v,["clean","dry"],["clinic zone","clinic region"]);
    checkTreatment(v,treatmentLocus&&required?["clinic region"]:undefined);
    if(!required){
      // The optional Site belongs to the chosen care arm, not to the independent measured Apply.
      const explicitOr=v.rows.some(row=>{
        const g=row.syntax?.instructionGraph;
        return g?.connectorSpans?.some(c=>c.coordination==="disjunction"&&c.actionEndpoints&&
          g.actions[c.actionEndpoints.leftActionIndex]?.predicate.lemma==="clean"&&g.actions[c.actionEndpoints.rightActionIndex]?.predicate.lemma==="dry");
      });
      const choices=v.rows.filter(r=>r.choice);
      const separateArms=choices.some(a=>a.syntax?.instructionGraph?.actions.some(f=>f.predicate.lemma==="clean")&&
        choices.some(b=>b.choice!.groupId===a.choice!.groupId&&b.choice!.branchId!==a.choice!.branchId&&b.syntax?.instructionGraph?.actions.some(f=>f.predicate.lemma==="dry")));
      expect(explicitOr||separateArms).toBe(true);
    }
  }
});
