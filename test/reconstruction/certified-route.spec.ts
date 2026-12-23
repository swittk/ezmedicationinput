import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
import {RouteCode} from "../../src/types";
function wires(s:string,options?:Parameters<typeof parseSig>[1]){
 const p=parseSig(s,options);
 return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)];
}
it.each([
 ["Take 2 tablets",2,"tab",RouteCode["Oral route"]],
 ["Take 2 tablets orally",2,"tab",RouteCode["Oral route"]],
 ["Take orally 2 tablets",2,"tab",RouteCode["Oral route"]],
 ["Apply 1 g topically",1,"g",RouteCode["Topical route"]],
 ["Apply topically 1 g",1,"g",RouteCode["Topical route"]],
 ["Inject 2 mL intravenously",2,"mL",RouteCode["Intravenous route"]]
] as const)("preserves one head's amount and actual Route across all public cold labels: %s",(s,q,u,route)=>{
 const original=wires(s),labels=new Set<string>();
 for(const w of original)for(const locale of ["en","th"])labels.add(formatSig(w,"long",{locale,realizationMode:"normalized"}));
 for(const w of [...original,...Array.from(labels).flatMap(label=>wires(label))]){
  const meds=importCanonicalCourse(w).stages.flatMap(stage=>stage.administrations).filter(a=>a.amounts?.length);
  expect(meds).toHaveLength(1);expect(meds[0].amounts).toMatchObject([{quantity:{value:q,unit:u}}]);
  expect(meds[0].route?.coding?.[0].code).toBe(route);
 }
});
it.each(["Take 2 tablets orally intravenously","Take 2 tablets orally orally","Do not take 3 tablets orally","Mix 3 tablets orally","Zorbix 3 tablets orally"])("cannot overwrite an original explicit route or license another medication %s",s=>{
 for(const w of wires(s))expect(importCanonicalCourse(w).stages.flatMap(st=>st.administrations.flatMap(a=>a.amounts??[]))).toEqual([]);
});
it("uses a caller's explicitly registered route token, not an English list",()=>{
 for(const w of wires("Inject 2 mL cliniciv",{routeMap:{cliniciv:RouteCode["Intravenous route"]}})){
 const a=importCanonicalCourse(w).stages[0].administrations[0];expect(a.route?.coding?.[0].code).toBe(RouteCode["Intravenous route"]);
 expect(a.amounts).toMatchObject([{quantity:{value:2,unit:"mL"}}]);
 }
});

it("distinguishes an original explicit Route from a verb's implicit route hint or a conflicting configured word",async()=>{
 const {checkLexicalWork}=await import("../../src/composition/bounded"),{measuredActionGrammar}=await import("../../src/composition/grammar/action/certified");
 const {tokenize}=await import("../../src/parser");
 const t=tokenize("Take orally");expect(t[0].annotations?.explicitRoute).toBeUndefined();expect(t[1].annotations?.explicitRoute?.code).toBe(RouteCode["Oral route"]);
 expect(t.map(x=>x.grammarText)).toEqual(["take","orally"]);
 const opts={routeMap:{orally:RouteCode["Intravenous route"],"clinic special route":RouteCode["Intravenous route"]}};
 for(const w of wires("Take 2 tablets orally",opts))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations.flatMap(a=>a.amounts??[]))).toHaveLength(0);
 for(const w of wires("Inject 2 mL clinic special route",opts))expect(importCanonicalCourse(w).stages[0].administrations[0].route?.coding?.[0].code).toBe(RouteCode["Intravenous route"]);
 for(const family of [measuredActionGrammar,measuredActionGrammar.configured!.using(opts)]){
  const p=checkLexicalWork(family).ports.filter(x=>x.id==="action.explicit-route"||x.id==="action.route-phrase");
  expect(p.map(x=>x.issues)).toEqual([[],[]]);expect(p.map(x=>x.work?.basis)).toEqual(["token-record","immutable-trie"]);
 }
});
it("selects the established internal compartment only for its physical drug and genuine source Site, never an exterior or clinic homograph",()=>{
 const ctrl:Parameters<typeof parseSig>[1]={siteCodeMap:{vein:{coding:{system:"urn:clinic",code:"access"},text:"vein"},"หลอดเลือดดำ":{coding:{system:"urn:clinic",code:"access"},text:"access landmark"}}};
 for(const [raw,opts,route,site] of [
  ["Give 2 mL into the vein",undefined,"47625008","181367001"],
  ["Give 2 mL เข้าหลอดเลือดดำ",undefined,"47625008","181367001"],
  ["Give 2 mL into the vein",ctrl,undefined,"access"],
  ["Give 2 mL เข้าหลอดเลือดดำ",ctrl,undefined,"access"],
  ["Give 2 mL on the vein",undefined,undefined,"181367001"],
  ["Give 1 tablet into the vein",undefined,undefined,"181367001"],
  ["Inject 2 mL into the vein",undefined,"47625008","181367001"]
 ] as const){const a=parseSig(raw,opts).fhir[0];expect(a.route?.coding?.[0].code,raw).toBe(route);expect(a.site?.coding?.[0].code,raw).toBe(site);}
});
