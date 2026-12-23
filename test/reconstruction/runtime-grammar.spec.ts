import {expect,it,vi} from "vitest";
import * as bounded from "../../src/composition/bounded";
import {install} from "../../src/composition/registry";
import {parseSig,registerMedicationGrammarFamilies} from "../../src/index";

it("reserves grammar certification for authoring across locale and custom catalog changes",()=>{
  const proof=vi.spyOn(bounded,"compileBoundedGrammar");
  try {
    const dose=(s:string,locale:string)=>parseSig(s,{locale}).fhir[0]?.doseAndRate?.[0]?.doseQuantity?.value;
    expect(dose("Take 1 tablet at noon","en")).toBe(1);
    expect(dose("กิน 1 เม็ด ตอนเที่ยง","th")).toBe(1);
    registerMedicationGrammarFamilies("en",[{lexicalPorts:[],phraseRules:[]}]);
    expect(dose("Take 2 tablets at noon","en")).toBe(2);
    expect(parseSig("Take 2 sampleunit at noon",{unitMap:{sampleunit:"tab"}}).fhir[0]?.doseAndRate?.[0]?.doseQuantity?.value).toBe(2);
    expect(proof).not.toHaveBeenCalled();
    install([]);
    expect(proof).toHaveBeenCalledTimes(1);
  } finally {
    registerMedicationGrammarFamilies("en",[]);
    proof.mockRestore();
  }
});
