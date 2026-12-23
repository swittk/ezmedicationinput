import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,inferDeclaredMedicationLocale,inferMedicationLocale,lintSig,nextDueDoses,parseSig,parseSigAsync,registerMedicationLanguagePack,registerMedicationLocaleDetector,toFhirR5Dosages} from "../../src";
import {shouldJoinAdjacentSourceTokens,withMedicationSourceI18n} from "../../src/locale-detection";
import {spanish} from "../../examples/language-packs/spanish";
const pack={...spanish,sourceObservation:{words:["tome","tómese","comprimidos"],priority:10}};
const opts={from:"2027-01-01T00:00:00Z",orderedAt:"2027-01-01T00:00:00Z",durationValue:9,durationUnit:"d" as const,timeZone:"UTC",limit:9};
it("resolves the same declared source language for tokenization, local syntax, numeric civil date, selected wording and cold wires",async()=>{
 let calls=0;registerMedicationLocaleDetector({locale:"ux",priority:9999,test:()=>{calls++;return false;},joinsAdjacentSourceTokens:true});
 registerMedicationLanguagePack(pack);
 const text="Tome dos comprimidos por vía oral a las ocho el 06/01/2027.";
 const check=(s:ReturnType<typeof parseSig>)=>{expect(s.meta.leftoverText).toBeUndefined();
  for(const wire of [s.meta.canonical.course!,s.fhir,s.fhirNext,toFhirR5Dosages(s.fhirNext)]){
   const w=JSON.parse(JSON.stringify(wire));expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(2);
   expect(nextDueDoses(w,opts).map(x=>x.slice(0,16))).toEqual(["2027-01-06T08:00"]);
  }};
 check(parseSig(text));check(parseSig(text,{locale:"es-MX"}));check(await parseSigAsync(text));lintSig(text);
 const r5=JSON.parse(JSON.stringify(parseSig(text).fhir));
 check(parseSig(formatSig(r5,"long",{locale:"es",realizationMode:"normalized"})));
 for(const [raw,expected] of [["Take 1 tablet orally at noon.","en"],["กิน 1 เม็ด ตอนเที่ยง","th"]] as const){
  expect(inferDeclaredMedicationLocale(raw)).toBe(expected);
  expect(calculateTotalUnits({...opts,dosage:parseSig(raw).fhir}).totalUnits).toBe(9);
 }
 expect(calls).toBe(0);inferMedicationLocale(text);expect(calls).toBe(1);
});
it("requires whole words, supports script boundaries, and forgets superseded source declarations",()=>{
 registerMedicationLanguagePack(pack);
 expect(inferDeclaredMedicationLocale("RETOMEADO.")).toBe("en");
 expect(inferDeclaredMedicationLocale("¿TÓMESE?")).toBe("es");
 expect(shouldJoinAdjacentSourceTokens("xก","ยx")).toBe(true);
 expect(shouldJoinAdjacentSourceTokens("กx","ยx")).toBe(false);
 expect(withMedicationSourceI18n("desconocido",undefined,true,"es-MX")).toEqual({es:"desconocido"});
 registerMedicationLanguagePack({...spanish,sourceObservation:{words:["nuevo"]}});
 expect(inferDeclaredMedicationLocale("tome")).toBe("en");
 expect(inferDeclaredMedicationLocale("NUEVO!")).toBe("es");registerMedicationLanguagePack(pack);
});
