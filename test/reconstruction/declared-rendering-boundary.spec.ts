import {it,expect} from "vitest";
import {compileMedicationClauseTemplate} from "../../src/locales/declared-clause";
import {parseSig,RouteCode,type CanonicalSigClause,type MedicationClauseTemplate} from "../../src";
import type {SigFormatContext} from "../../src/i18n";
const template:MedicationClauseTemplate={words:[{field:"method",forms:[{system:"http://snomed.info/sct",code:"738990001",text:"M"}]},
 {field:"quantity",digits:true},{field:"unit",forms:{tab:{one:"U",other:"UU"}}},{field:"route",forms:{[RouteCode["Oral route"]]:"R"}},
 {field:"clock",forms:{"08:00":"T"}},{field:"civil-date",format:"dmy"}]};
it("reads only the selected fields; current facts with unsupported scope remain a complete default, not a simpler affirmative",()=>{
 const m=parseSig("Take 2 tablets orally at 08:00 on 2027-01-06.").meta.canonical.clauses[0],fn=compileMedicationClauseTemplate(template);
 const render=(c:CanonicalSigClause)=>fn({clause:new Proxy(c,{get(t,k,r){if(k==="raw"||k==="rawText")throw Error("selected rendering cannot reparse input");return Reflect.get(t,k,r);}}),defaultText:"full rendition"} as SigFormatContext);
 expect(render(m)).toBe("M 2 UU R T 06/01/2027.");
 for(const x of [
  ...["2027-01-06T13:37:00Z","2027-01-06T13:37:00+07:00","2027-01-06T00:00:00-04:00"].flatMap(fhirDateTime=>[undefined,["08:00"]].map(timeOfDay=>({...m,schedule:{calendarEvents:[{...m.schedule!.calendarEvents![0],fhirDateTime}],timeOfDay}}))),
  {...m,route:undefined},
  {...m,route:{code:RouteCode["Nasal route"],text:"nasal"}},
  {...m,schedule:{...m.schedule,timeOfDay:["08:00","22:00"]}},
  {...m,schedule:{...m.schedule,boundsEnd:"2027-01-20"}},
  {...m,dose:{unit:"tab",range:{low:1,high:2}}},
  parseSig("Do not take 2 tablets orally at 08:00.").meta.canonical.clauses[0],
  parseSig("Take 2 tablets orally at 08:00 as needed for pain.").meta.canonical.clauses[0]
 ] as CanonicalSigClause[])expect(render(x)).toBe("full rendition");
});
