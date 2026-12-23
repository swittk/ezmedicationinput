import {it,expect} from "vitest";
import {parseSig,registerMedicationLanguagePack,registerMedicationLexerLocalePack,nextDueDoses,calculateTotalUnits} from "../../src";
import {tokenize} from "../../src/parser";
it("a registered original date layout, not a new parser or scheduler, supplies physical words and field positions",()=>{
 const locale="qcv", config={locale,apply:(tokens:Parameters<import("../../src/lexer/locale").MedicationLexerLocalePack["apply"]>[0])=>[...tokens],dateLexicon:{
  governors:[{surface:"uponish",relation:"event" as const}],months:[{month:1,forms:["sunmonth"]}],
  namedLayouts:[["day",{literal:"ofish"},"month",{literal:"inyear"},"year"]] as const}};
 registerMedicationLexerLocalePack(config);
 const options={locale},env={from:"2027-01-01T00:00:00Z",orderedAt:"2027-01-01T00:00:00Z",durationValue:7,durationUnit:"d" as const,timeZone:"UTC"};
 for(const text of ["Take 2 tablets at noon uponish 6 ofish sunmonth inyear 2027.","Take 2 tablets at noon uponish 06/01/2027."]){
   const p=parseSig(text,options);for(const dosage of [p.fhir,p.fhirNext,p.meta.canonical.course!]){
    expect(calculateTotalUnits({...env,dosage}).totalUnits).toBe(2);
    const due=nextDueDoses(dosage,env);expect(due).toHaveLength(1);expect(JSON.stringify(due)).toContain("2027-01-06");}
 }
 const rows=tokenize("6 ofish sunmonth inyear 2027",options);
 expect(rows[0].originalCalendar?.layout0?.event.sourceText).toBe("6 ofish sunmonth inyear 2027");
 for(const bad of ["33 ofish sunmonth inyear 2027","6 other sunmonth inyear 2027","6 ofish sunmonth missing 2027"])
  expect(tokenize(bad,options)[0].originalCalendar?.layout0).toBeUndefined();
});
it("a language registration owns numeric-date interpretation unless the caller requests another order",()=>{
 const locale="qdw",rendering={words:[{field:"method",forms:[]},{field:"quantity",digits:true},{field:"unit",forms:{}}]} as const;
 function iso(options?:import("../../src/types").ParseOptions){return tokenize("06/01/2027",{locale,...options})[0].originalCalendar?.[1]?.event.isoDate;}
 registerMedicationLanguagePack({locale,rendering,lexicon:{dateOrder:"MDY"}});expect(iso()).toBe("2027-06-01");
 expect(iso({datePolicy:{dateOrder:"DMY"}})).toBe("2027-01-06");
 registerMedicationLanguagePack({locale,rendering,lexicon:{dateOrder:"DMY"}});expect(iso()).toBe("2027-01-06");
});
