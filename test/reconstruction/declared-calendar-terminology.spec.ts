import {it,expect} from "vitest";
import {registerMedicationLanguagePack,parseSig,calculateTotalUnits,nextDueDoses,toFhirR5Dosages,importCanonicalCourse} from "../../src";
import {spanish} from "../../examples/language-packs/spanish";
const locale="qmc",input="Tome un comprimido por vía oral el primer lunes de cada mes.";
const query={from:"2027-01-01T00:00:00Z",orderedAt:"2027-01-01T00:00:00Z",timeZone:"UTC",durationValue:60,durationUnit:"d" as const,limit:3};
it("installs original constituent vocabulary in a public declarative language pack, without an alternate parser or altered clinical rule",()=>{
 const lexicon={...spanish.lexicon,words:[...spanish.lexicon.words??[],{form:"lunes",lexeme:"mon"}]};
 const opts={locale,datePolicy:{referenceDate:"2027-01-01"}};
 registerMedicationLanguagePack({...spanish,locale,lexicon});
 expect(nextDueDoses(parseSig(input,opts).fhir,query)).toEqual([]);
 const monthlyCalendar={ordinalWords:{primer:1},ordinalArticles:[["el"]],monthFrames:[["de","cada","mes"]]};
 registerMedicationLanguagePack({...spanish,locale,lexicon:{...lexicon,monthlyCalendar}});
 const p=parseSig(input,opts);expect(p.meta.leftoverText).toBeFalsy();
 for(const raw of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  const d=JSON.parse(JSON.stringify(raw)),m=importCanonicalCourse(d).stages.flatMap(s=>s.administrations)[0];
  expect(m.schedule?.recurrence).toMatchObject({period:1,periodUnit:"mo",weekdayOrdinal:1,dayOfWeek:["mon"]});
  expect(nextDueDoses(d,query).map(t=>t.slice(0,10))).toEqual(["2027-01-04","2027-02-01","2027-03-01"]);
  expect(calculateTotalUnits({...query,dosage:d}).totalUnits).toBe(3);
 }
 registerMedicationLanguagePack({...spanish,locale,lexicon});
 expect(nextDueDoses(parseSig(input,opts).fhir,query)).toEqual([]);
});
