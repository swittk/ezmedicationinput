import {it,expect} from "vitest";
import {parseSig,registerMedicationLanguagePack,importCanonicalCourse} from "../../src";
import {spanish} from "../../examples/language-packs/spanish";
it("only the installed original hour-unit declaration licenses a bare numeric civil hour",()=>{
 const locale="qcs",install=(word:string)=>registerMedicationLanguagePack({...spanish,locale,lexicon:{...spanish.lexicon,clockSuffixSequences:[[word]]}});
 const clocks=(suffix:string)=>importCanonicalCourse(parseSig("Tome dos comprimidos por vía oral 20 "+suffix,{locale}).fhirNext).stages.flatMap(s=>s.administrations).flatMap(a=>a.schedule?.recurrence?.clocks??[]);
 install("civhora");expect(clocks("civhora")).toEqual(["20:00:00"]);expect(clocks("nuevahora")).toEqual([]);
 install("nuevahora");expect(clocks("civhora")).toEqual([]);expect(clocks("nuevahora")).toEqual(["20:00:00"]);
});
