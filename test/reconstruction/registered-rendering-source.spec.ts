import {expect,it} from "vitest";
import {parseSig,formatSig,nextDueDoses} from "../../src";
const raw="Take 2 tablets orally at 8:00 am.", env={orderedAt:"2027-01-01T00:00:00Z",from:"2027-01-01T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:2};
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
it("only the actual fully represented original acquires text coverage, without granting clinical edit authority",()=>{
 const p=parseSig(raw,{i18n:{formatLong:()=>raw}}),r5=clone(p.fhir),norm=formatSig(r5,"long",{locale:"th",realizationMode:"normalized"});
 expect(norm).not.toContain(raw);expect(nextDueDoses(parseSig(norm,{locale:"th"}).fhir,env)).toEqual(nextDueDoses(r5,env));
 const other="Use the separately provided clinic card.";const independent=parseSig(raw,{i18n:{formatLong:()=>other}}).fhir;
 expect(formatSig(clone(independent),"long",{locale:"th",realizationMode:"normalized"})).toContain(other);
 const edited=clone(p.fhir);edited[0].text="New unrelated instructions.";
 expect(formatSig(edited,"long",{realizationMode:"roundtrip"})).toContain("New unrelated instructions");
});
