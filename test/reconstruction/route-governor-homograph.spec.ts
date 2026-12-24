import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDoses,calculateTotalUnits,RouteCode,type ParseOptions} from "../../src";
const q={from:"2027-01-01",orderedAt:"2027-01-01",timeZone:"UTC",durationValue:3,durationUnit:"d" as const,limit:4};
function wires(s:string,o:ParseOptions={}){const p=parseSig(s,o);expect(p.meta.leftoverText,s).toBeFalsy();
 return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
function cold(s:string,o:ParseOptions={}){const original=wires(s,o),labels=new Map<string,string>();for(const w of original)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);return [...original,...Array.from(labels,([text,locale])=>wires(text,{...o,locale})).flat()];}
it.each(["1 tablet in the morning, 2 tablets in the evening for 3 days","1 TABLET IN THE MORNING, 2 TABLETS IN THE EVENING FOR 3 DAYS"])("a single governed daypart does not independently state a nasal route: %s",raw=>{
 for(const w of cold(raw)){const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.map(a=>a.amounts?.[0].quantity)).toMatchObject([{value:1,unit:"tab"},{value:2,unit:"tab"}]);
  expect(rows.map(a=>a.schedule?.recurrence?.anchors)).toEqual([["MORN"],["EVE"]]);expect(rows.some(a=>a.route)).toBe(false);
  expect(nextDueDoses(w,q).map(d=>d.slice(11,16))).toEqual(["08:00","19:00","08:00","19:00"]);expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:9,unit:"tab"});
 }
});
it.each(["2 puffs IN daily","2 puffs in daily","2 sprays IN in the morning"])("retains a genuine independent abbreviated route in either case: %s",raw=>{
 for(const w of cold(raw)){const [a]=importCanonicalCourse(w).stages[0].administrations;expect(a.route?.coding?.[0]?.code).toBe("46713006");expect(a.amounts?.[0].quantity.value).toBe(2);}
});
it("retains an explicitly configured route gloss instead of overriding it with the stock ambiguity preference",()=>{
 for(const w of cold("2 mL in the morning",{routeMap:{in:RouteCode["Intravenous route"]}})){const [a]=importCanonicalCourse(w).stages[0].administrations;expect(a.route?.coding?.[0]?.code).toBe("47625008");expect(a.amounts?.[0].quantity).toMatchObject({value:2,unit:"mL"});}
});
