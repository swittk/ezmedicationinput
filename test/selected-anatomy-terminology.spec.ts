import {expect,it} from "vitest";
import {parseSig,parseSigAsync,toFhirR5Dosages,importCanonicalCourse,type SiteCodeLookupRequest} from "../src";
it.each(["sync","async"])("resolves the actual anatomical noun with its own modifiers and landmark, not the landmark as patient (%s)",async style=>{
 const source="Apply 1 g to intact skin below the left knee at noon",requests:SiteCodeLookupRequest[]=[];
 const answer=(r:SiteCodeLookupRequest)=>{requests.push(r);return {text:"skin",coding:{system:"urn:clinic",code:"clinical-skin"}};};
 const p=style==="sync"?parseSig(source,{siteCodeResolvers:answer}):await parseSigAsync(source,{siteCodeResolvers:async r=>answer(r)});
 expect(requests).toHaveLength(1);const r=requests[0];expect(r).toMatchObject({text:"intact skin",canonical:"skin",nominalModifiers:["intact"],range:{start:13,end:24},spatialRelation:{targetText:"left knee",relationText:"below"}});
 expect(source.slice(r.range!.start,r.range!.end)).toBe(r.sourceText);
 for(const d of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  const m=importCanonicalCourse(JSON.parse(JSON.stringify(d))).stages[0].administrations[0];expect(m.target?.text).toBe("intact skin");
  expect(m.target?.coding).toContainEqual(expect.objectContaining({system:"urn:clinic",code:"clinical-skin"}));
  expect(m.siteSpatialRelation).toMatchObject({relationText:"below",targetText:"left knee"});expect(m.amounts?.[0].quantity).toMatchObject({value:1,unit:"g"});
 }
});
it("does not turn the landmark into a primary anatomy or the preparation vessel into a patient",()=>{
 for(const [s,label,relation] of [["Apply 1 g below the left knee at noon","below the left knee","left knee"],["Pour 2 mL into a cup then apply to the wound at noon","wound",undefined]] as const){
  const requests:SiteCodeLookupRequest[]=[];const p=parseSig(s,{siteCodeResolvers:r=>{requests.push(r);return undefined}});
  expect(requests.map(r=>r.text)).toEqual([label]);expect(requests[0].spatialRelation?.targetText).toBe(relation);
  expect(p.meta.canonical.course.stages[0].administrations[0].amounts).toHaveLength(1);
 }
});
