import {
  hasUntranslatedText,
  importCanonicalCourse,
  parseSig,
  projectCanonicalCourse,
  registerSigLocalization,
  getInstructionActionLocaleAdapter,
  formatSig,
  calculateTotalUnits,
  toFhirR5Dosages,
  getMedicationLexerLocalePack,
  registerInstructionActionLocaleAdapter,
  registerMedicationLexerLocalePack, withPrimitiveTranslation
} from "../src/index";
import { lexInput } from "../src/lexer/lex";
import { LexKind } from "../src/lexer/token-types";
import { parseClockAt } from "../src/hpsg/lexical-classes";
import { activityEventNominalAt, administrationWindowTemplateAt } from "../src/hpsg/rule-context";
import { realizeInstructionGraph } from "../src/instruction-graph";
import { getPrimitiveTranslation } from "../src/fhir-translations";
import { localizedValue } from "../src/localization";
import { getAdviceLocaleAdapter } from "../src/advice-locale-adapter";
import { describe, expect, it } from "vitest";
import { resolveSigLocalization } from "../src/i18n";
import { resolveMedicationInstructionActionCandidates } from "../src/instruction-action-terminology";
import {
  AdviceArgumentRole,
  AdviceForce,
  AdviceRelation,
  FhirPeriodUnit,
  type ParseOptions,
  type AdviceFrame,
  type FhirDosage,
  type FhirR6DosageInstruction,
  type FormatOptions
} from "../src/types";
import { suggestSig } from "../src/suggest";

// FULL623865: independently supplied wire wording, typed identity, and exact neighboring controls.
import * as release623865 from "../src/index";

type Release623865Expected =
  | { kind: "range-eye"; allocation: "total" | "per-target"; display: string | null }
  | { kind: "range-mg"; normalized: { unit: string; unitKind: string; unitSemantics: { unit: string; kind: string } } }
  | { kind: "time"; normalized: string; label: string; locale: "en" | "th"; fragment: string; quantity: { value: number; unit: string } }
  | { kind: "cycle"; qualifier: string; days: number[] }
  | { kind: "prn-regional"; label: string }
  | { kind: "method-audit"; thaiAudit: boolean }
  | { kind: "all-volumes"; values: number[] }
  | { kind: "patch"; thaiLabel: string }
  | { kind: "prn-projection"; text: string; thaiLabel: string; coding: { system: string; code: string; display: string } };
interface Release623865Fixture {
  id: string;
  finding: string;
  source?: string;
  r5?: FhirDosage[];
  r6?: FhirR6DosageInstruction;
  expected: Release623865Expected;
  formatOptions?: FormatOptions;
  provider?: { kind: string; locale: string };
}

describe("FULL623865 complete Release wording and identity", () => {
  const fixtures = [
    {"id":"range-eye-per-target","finding":"I01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}},"high":{"value":2,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"per-target"}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"concept":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]}},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}},"high":{"value":2,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"per-target"}]}]}]},"expected":{"kind":"range-eye","allocation":"per-target","display":"ophthalmic drops"}},
    {"id":"range-eye-total","finding":"I01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}},"high":{"value":2,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"total"}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"concept":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]}},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}},"high":{"value":2,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"total"}]}]}]},"expected":{"kind":"range-eye","allocation":"total","display":"ophthalmic drops"}},
    {"id":"range-eye-stock","finding":"I01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop"},"high":{"value":2,"unit":"drop"}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"per-target"}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"concept":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]}},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop"},"high":{"value":2,"unit":"drop"}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"per-target"}]}]}]},"expected":{"kind":"range-eye","allocation":"per-target","display":null}},
    {"id":"range-mg-thai","finding":"B01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":250,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มก."}]}]}},"high":{"value":500,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มก."}]}]}}}}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":250,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มก."}]}]}},"high":{"value":500,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มก."}]}]}}}}]}]}]},"expected":{"kind":"range-mg","normalized":{"unit":"mg","unitKind":"metric","unitSemantics":{"unit":"mg","kind":"metric"}}},"formatOptions":{"locale":"th"},"importPreview":true},
    {"id":"range-mg-stock","finding":"B01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":250,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg"},"high":{"value":500,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg"}}}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":250,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg"},"high":{"value":500,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg"}}}]}]}]},"expected":{"kind":"range-mg","normalized":{"unit":"mg","unitKind":"metric","unitSemantics":{"unit":"mg","kind":"metric"}}},"formatOptions":{"locale":"th"},"importPreview":true},
    {"id":"event-qualified-complete","finding":"I09","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"breakfast at home minus 15 minutes on dialysis days"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"breakfast at home minus 15 minutes on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"breakfast at home minus 15 minutes on dialysis days"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"breakfast at home minus 15 minutes on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"CM","label":"breakfast at home minus 15 minutes on dialysis days","locale":"en","fragment":"breakfast at home minus 15 minutes on dialysis days","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"event-locative-anchor","finding":"I09","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"breakfast at home"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"breakfast at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"breakfast at home"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"breakfast at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"CM","label":"breakfast at home","locale":"en","fragment":"15 minutes before breakfast at home","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-qualified-anchor","finding":"I10","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before 08:00 on dialysis days"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00 on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before 08:00 on dialysis days"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00 on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"before 08:00 on dialysis days","locale":"en","fragment":"15 minutes before 08:00 on dialysis days","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-bare-anchor","finding":"I10","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before 08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before 08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"before 08:00","locale":"en","fragment":"15 minutes before 08:00","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-complete-measured","finding":"I10","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"15 minutes before 08:00 on dialysis days"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"15 minutes before 08:00 on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"15 minutes before 08:00 on dialysis days"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"15 minutes before 08:00 on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"15 minutes before 08:00 on dialysis days","locale":"en","fragment":"15 minutes before 08:00 on dialysis days","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-complete-later-offset","finding":"I10","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00 on dialysis days minus 15 minutes"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"08:00 on dialysis days minus 15 minutes"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00 on dialysis days minus 15 minutes"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"08:00 on dialysis days minus 15 minutes"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"08:00 on dialysis days minus 15 minutes","locale":"en","fragment":"08:00 on dialysis days minus 15 minutes","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-qualified-selected-seconds","finding":"I10","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00 at home"},{"url":"normalized","valueString":"08:00:30"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"08:00 at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00 at home"},{"url":"normalized","valueString":"08:00:30"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"08:00 at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00:30","label":"08:00 at home","locale":"en","fragment":"15 minutes before 08:00:30 at home","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-stock-selected-anchor","finding":"B04","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"8 a.m."},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"8 a.m."}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"8 a.m."},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"8 a.m."}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"8 a.m.","locale":"en","fragment":"15 minutes before 8 a.m.","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-custom-direct-time-contract","finding":"B04","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"8 a.m."},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"8 a.m."}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"8 a.m."},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"8 a.m."}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"8 a.m.","locale":"en","fragment":"15 minutes before 8 a.m.","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"},"provider":{"locale":"en","kind":"direct-time"}},
    {"id":"clock-thai-selected-anchor","finding":"B04","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"ก่อน08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"ก่อน08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"ก่อน08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"ก่อน08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"ก่อน08:00","locale":"th","fragment":"15 นาทีก่อน08:00","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"th"}},
    {"id":"cycle-duplicate-day-one","finding":"O01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)"}},{"url":"dayOneSource","valueString":"the first day of full menstrual flow, not spotting"},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"the first day of full menstrual flow, not spotting"}]}],"additionalInstruction":[{"text":"the first day of full menstrual flow, not spotting"}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)"}},{"url":"dayOneSource","valueString":"the first day of full menstrual flow, not spotting"},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"the first day of full menstrual flow, not spotting"}]}],"additionalInstruction":[{"text":"the first day of full menstrual flow, not spotting"}]}]}]},"expected":{"kind":"cycle","qualifier":"the first day of full menstrual flow, not spotting","days":[2,3,4]}},
    {"id":"cycle-independent-day-one","finding":"O01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)"}},{"url":"dayOneSource","valueString":"the first day of full menstrual flow, not spotting"},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"the first day of full menstrual flow, not spotting"}]}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)"}},{"url":"dayOneSource","valueString":"the first day of full menstrual flow, not spotting"},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"the first day of full menstrual flow, not spotting"}]}]}]}]},"expected":{"kind":"cycle","qualifier":"the first day of full menstrual flow, not spotting","days":[2,3,4]}},
    {"id":"prn-regional-request","finding":"B06","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Pain","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic pain"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"clinic aching"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"22253000","display":"Pain"}]}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Pain","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic pain"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"clinic aching"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"22253000","display":"Pain"}]}]}]}]},"expected":{"kind":"prn-regional","label":"clinic aching"},"formatOptions":{"locale":"en-GB"}},
    {"id":"prn-base-request","finding":"B06","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Pain","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic pain"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"clinic aching"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"22253000","display":"Pain"}]}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Pain","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic pain"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"clinic aching"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"22253000","display":"Pain"}]}]}]}]},"expected":{"kind":"prn-regional","label":"clinic pain"},"formatOptions":{"locale":"en"}},
    {"id":"method-qualified-untranslated","finding":"B07","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Apply thinly with the supplied applicator","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}]}}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Apply thinly with the supplied applicator","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}]}}]}]},"expected":{"kind":"method-audit","thaiAudit":true}},
    {"id":"method-stock-covered","finding":"B07","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"To be spread thinly","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}]}}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"To be spread thinly","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}]}}]}]},"expected":{"kind":"method-audit","thaiAudit":false}},
    {"id":"method-qualified-translated","finding":"B07","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Apply thinly with the supplied applicator","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ทาบางๆ ด้วยอุปกรณ์ที่ให้มา"}]}]}}}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Apply thinly with the supplied applicator","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ทาบางๆ ด้วยอุปกรณ์ที่ให้มา"}]}]}}}]}]},"expected":{"kind":"method-audit","thaiAudit":false}},
    {"id":"rinse-five-saline","finding":"B09","source":"Rinse 5 mL saline","expected":{"kind":"all-volumes","values":[5]}},
    {"id":"rinse-five","finding":"B09","source":"Rinse 5 mL","expected":{"kind":"all-volumes","values":[5]}},
    {"id":"rinse-ten-with","finding":"B09","source":"Rinse with 10 mL of saline twice daily","expected":{"kind":"all-volumes","values":[10]}},
    {"id":"rinse-ten-direct","finding":"B09","source":"Rinse 10 mL of saline twice daily","expected":{"kind":"all-volumes","values":[10]}},
    {"id":"patch-distinct-thai-quantity","finding":"B14","r5":[{"method":{"text":"Apply"},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"patch","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic patch"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"แผ่นยาคลินิก"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"timbre"}]}]}}}]}],"r6":{"step":[{"component":[{"method":{"text":"Apply"},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"patch","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic patch"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"แผ่นยาคลินิก"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"timbre"}]}]}}}]}]}]},"expected":{"kind":"patch","thaiLabel":"แผ่นยาคลินิก"}},
    {"id":"prn-explicit-projection-translation","finding":"B20","r5":[{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Wound itching","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"คันแผลตามที่คลินิกระบุ"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"อาการคันตามที่ระบุ"}]}]}],"r6":{"step":[{"component":[{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Wound itching","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"คันแผลตามที่คลินิกระบุ"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"อาการคันตามที่ระบุ"}]}]}]}]},"expected":{"kind":"prn-projection","text":"Wound itching","thaiLabel":"คันแผลตามที่คลินิกระบุ","coding":{"system":"http://snomed.info/sct","code":"418363000","display":"อาการคันตามที่ระบุ"}}},
  ] as unknown as Release623865Fixture[];
  const clone = <T,>(value: T): T => structuredClone(value);
  const literalCount = (text: string, fragment: string) =>
    text.toLocaleLowerCase("en").split(fragment.toLocaleLowerCase("en")).length - 1;
  const allVolumes = (text: string) => Array.from(
    text.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:mL\b|มิลลิลิตร|มล\.)/giu),
    match => Number(match[1]));

  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const fixtureBefore = clone(fixture);
    const parsed = fixture.source === undefined ? undefined : release623865.parseSig(fixture.source);
    const parsedBefore = parsed && clone(parsed);
    const inputs: Array<Parameters<typeof release623865.importCanonicalCourse>[0]> = parsed
      ? [parsed.meta.canonical.course, clone(parsed.fhir), clone(parsed.fhirNext)]
      : [release623865.importCanonicalCourse(clone(fixture.r5!)),
        clone(fixture.r5!), clone(fixture.r6!)];
    const exercise = () => {
      for (const input of inputs) {
        const inputBefore = clone(input);
        const course = release623865.importCanonicalCourse(input), courseBefore = clone(course);
        const member = course.stages[0].administrations[0];
        const texts = Object.fromEntries((["en", "th"] as const).map(locale => [locale,
          Object.fromEntries((["short", "long"] as const).map(style => [style,
            release623865.formatSig(input, style, { locale, realizationMode: "normalized" })]))
        ])) as Record<"en" | "th", Record<"short" | "long", string>>;
        const expected = fixture.expected;
        if (expected.kind === "range-eye") {
          expect(member.amounts?.[0]?.range?.low).toMatchObject({ value: 1, unit: "drop" });
          expect(member.amounts?.[0]?.range?.high).toMatchObject({ value: 2, unit: "drop" });
          expect(member.doseAllocation).toBe(expected.allocation);
          expect(member.target?.coding).toEqual(fixture.r5![0].site!.coding);
          for (const style of ["short", "long"] as const) {
            const englishUnit = typeof expected.display === "string"
              ? expected.display.replace(/[.*+?^{}()|[\]\\$]/gu, "\\$&") : "drops?";
            expect(texts.en[style]).toMatch(new RegExp(
              "(?<![\\d.])1\\s*(?:to|[–-])\\s*2\\s*" + englishUnit + "(?=\\s|[.;,]|$)", "iu"));
            expect(texts.th[style]).toMatch(/(?<![\d.])1\s*(?:ถึง|[–-])\s*2\s*หยด/u);
          }
          if (expected.allocation === "per-target") {
            expect(texts.en.short).toMatch(/each eye/i);
            expect(texts.en.short).not.toContain("across 2 sites");
            expect(texts.th.short).toContain("ตาข้างละ");
            expect(texts.en.long).toContain("each eye");
            expect(texts.en.long).not.toContain("across 2 sites");
            expect(texts.th.long).toContain("ตาข้างละ");
          } else {
            for (const style of ["short", "long"] as const) {
              expect(texts.en[style]).toMatch(/both eyes/iu);
              expect(texts.th[style]).toMatch(/ตา(?:ทั้ง)?สองข้าง/u);
              expect(texts.en[style]).not.toMatch(/\b(?:each|per)[ -]eye\b/iu);
              expect(texts.th[style]).not.toContain("ตาข้างละ");
            }
          }
        } else if (expected.kind === "range-mg") {
          expect(member.amounts?.[0]?.range?.low).toMatchObject({ value: 250, unit: "mg" });
          expect(member.amounts?.[0]?.range?.high).toMatchObject({ value: 500, unit: "mg" });
          for (const style of ["short", "long"] as const) {
            expect(texts.en[style]).toMatch(/(?<![\d.])250\s*(?:to|[–-])\s*500\s*mg\b/iu);
            expect(texts.th[style]).toMatch(/(?<![\d.])250\s*(?:ถึง|[–-])\s*500\s*(?:มก\.|มิลลิกรัม)/u);
          }
          const projected = release623865.projectCanonicalCourse(course).fhir[0];
          expect(projected.doseAndRate?.[0]?.doseRange).toStrictEqual(fixture.r5![0].doseAndRate![0].doseRange);
          for (const locale of ["en", "th"] as const) {
            const imported = release623865.fromFhirDosage(clone(projected), { locale, realizationMode: "normalized" });
            expect(imported.meta.normalized).toMatchObject(expected.normalized);
            expect(imported.fhir).toStrictEqual(projected);
          }
        } else if (expected.kind === "time") {
          const action = member.syntax?.instructionGraph?.actions.find(item => item.predicate.lemma === "call");
          expect(action).toBeDefined();
          const time = action!.args.find(argument => argument.role === "time")!;
          expect(time.text).toBe(expected.label);
          expect(time.normalized).toBe(expected.normalized);
          expect(time.quantity).toMatchObject(expected.quantity);
          expect(time.sourceRelationCoding).toStrictEqual({
            system: "http://snomed.info/sct", code: "421718005", display: "Before - dosing instruction fragment"
          });
          expect(time.i18n?.[expected.locale]).toBe(expected.label);
          expect(time.sourceId).toBe("selected-clock");
          expect(time.quantity?.fieldMetadata?.unit).toStrictEqual({ _valueString: { id: "duration-unit" } });
          const selected = texts[expected.locale].long;
          expect(selected).toContain(expected.fragment);
          if (expected.label === "breakfast at home")
            expect(selected).toMatch(/\bcall\b[^.;]*\b15 minutes before breakfast at home\b/iu);
          if (expected.fragment === "15 minutes before 08:00 on dialysis days")
            expect(selected).toMatch(/\bcall (?:the )?clinic\b[^.;]*\b15 minutes before 08:00 on dialysis days\b/iu);
          expect(literalCount(selected, expected.fragment)).toBe(1);
          expect(Array.from(selected.matchAll(/(?<![\d.])15(?![\d.])/gu))).toHaveLength(1);
          // Existing short formatting owns the primary dose; separate graph Call instructions are long wording.
          expect(texts.en.short).toBe("1 tab 1x/d 08:00");
          expect(texts.th.short).toBe("1 เม็ด วันละครั้ง 08:00");
        } else if (expected.kind === "cycle") {
          expect(member.cycleDays?.days).toStrictEqual(expected.days);
          expect(member.cycleDays?.dayOneSourceText).toBe(expected.qualifier);
          expect(member.cycleDays?.dayOneEvent?.code).toBe("769564007");
          for (const locale of ["en", "th"] as const) for (const style of ["short", "long"] as const) {
            expect(texts[locale][style].toLocaleLowerCase("en")).toContain(expected.qualifier.toLocaleLowerCase("en"));
            expect(literalCount(texts[locale][style], expected.qualifier)).toBe(1);
          }
        } else if (expected.kind === "prn-regional") {
          expect(member.asNeeded).toBe(true);
          expect(member.syntax?.prn?.reason).toMatchObject({
            text: "Pain", i18n: { en: "clinic pain", "en-gb": "clinic aching" },
            coding: { system: "http://snomed.info/sct", code: "22253000", display: "Pain" }
          });
          const optionsBefore = clone(fixture.formatOptions);
          for (const style of ["short", "long"] as const) {
            const value = release623865.formatSig(input, style,
              { realizationMode: "normalized", ...clone(fixture.formatOptions!) });
            expect(value).toContain(expected.label);
            expect(literalCount(value, expected.label)).toBe(1);
            expect(value).not.toContain(expected.label === "clinic pain" ? "clinic aching" : "clinic pain");
          }
          expect(fixture.formatOptions).toStrictEqual(optionsBefore);
        } else if (expected.kind === "method-audit") {
          expect(member.method?.text).toBe(fixture.r5![0].method!.text);
          expect(member.method?.coding).toStrictEqual(fixture.r5![0].method!.coding);
          expect(member.method?._text).toStrictEqual(fixture.r5![0].method!._text);
          expect(release623865.hasUntranslatedText(input, "th")).toBe(expected.thaiAudit);
        } else if (expected.kind === "all-volumes") {
          expect(member.amounts?.[0]?.quantity).toMatchObject({ value: expected.values[0], unit: "mL" });
          for (const locale of ["en", "th"] as const) for (const style of ["short", "long"] as const) {
            const preview = texts[locale][style];
            expect(allVolumes(preview)).toStrictEqual(expected.values);
            if (expected.values[0] === 10)
              expect(preview).toMatch(locale === "en" ? /\b(?:BID|twice daily|twice a day)\b/iu : /วันละ\s*2\s*ครั้ง/u);
          }
        } else if (expected.kind === "patch") {
          expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "patch" });
          for (const style of ["short", "long"] as const) {
            expect(texts.th[style]).toContain(expected.thaiLabel);
            const escaped = expected.thaiLabel.replace(/[.*+?^{}$()|[\]\\]/gu, "\\$&");
            const quantities = Array.from(texts.th[style].matchAll(
              new RegExp("(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s+" + escaped, "gu")), match => Number(match[1]));
            expect(quantities).toStrictEqual([1]);
          }
        } else if (expected.kind === "prn-projection") {
          expect(member.asNeeded).toBe(true);
          expect(member.syntax?.prn?.reason).toMatchObject({
            text: expected.text, coding: expected.coding, i18n: { th: expected.thaiLabel }
          });
          const projected = release623865.projectCanonicalCourse(course).fhirNext;
          const concepts = projected.step![0].component[0].asNeededFor;
          expect(concepts).toStrictEqual(fixture.r6!.step![0].component[0].asNeededFor);
          const freshWire = JSON.parse(JSON.stringify(projected)) as FhirR6DosageInstruction;
          const reimported = release623865.importCanonicalCourse(freshWire);
          expect(reimported.stages[0].administrations[0].syntax?.prn?.reason).toStrictEqual(member.syntax?.prn?.reason);
          for (const style of ["short", "long"] as const) {
            expect(texts.th[style]).toContain(expected.thaiLabel);
            expect(release623865.formatSig(freshWire, style, { locale: "th", realizationMode: "normalized" }))
              .toContain(expected.thaiLabel);
          }
        }
        expect(input).toStrictEqual(inputBefore);
        expect(course).toStrictEqual(courseBefore);
      }
    };
    if (fixture.provider?.kind === "direct-time") {
      const stock = release623865.getInstructionActionLocaleAdapter(fixture.provider.locale);
      let selectedAdapter = stock;
      const calls: Array<{ count: number; before: unknown[]; after: unknown[] }> = [];
      release623865.registerInstructionActionLocaleAdapter({
        ...stock,
        directTime: function(time, selected, relation, locale) {
          const before = clone(Array.from(arguments));
          const result = stock.directTime?.call(this, time, selected, relation, locale);
          calls.push({ count: arguments.length,
            before, after: clone(Array.from(arguments)) });
          return result;
        }
      });
      selectedAdapter = release623865.getInstructionActionLocaleAdapter(fixture.provider.locale);
      try {
        exercise();
        expect(calls.length).toBeGreaterThan(0);
        for (const call of calls) {
          expect(call.count).toBe(4);
          expect(call.after).toStrictEqual(call.before);
        }
      } finally {
        release623865.registerInstructionActionLocaleAdapter(stock);
        expect(release623865.getInstructionActionLocaleAdapter(fixture.provider.locale)).toStrictEqual(stock);
      }
    } else exercise();
    expect(parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});

// FULL625031: complete selected wording and independently scoped assertions.
import * as release625031 from "../src/index";
describe("FULL625031 selected wording and complete owner coverage", () => {
  const fixtures: any[] = [
  {
    "id": "compact-import-daily",
    "finding": "I06",
    "expected": {
      "kind": "compact",
      "cadence": "daily"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "dayOfWeek": [
              "mon",
              "tue",
              "wed",
              "thu",
              "fri"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "sat"
              },
              {
                "url": "day",
                "valueCode": "sun"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "dayOfWeek": [
                    "mon",
                    "tue",
                    "wed",
                    "thu",
                    "fri"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
                  "extension": [
                    {
                      "url": "day",
                      "valueCode": "sat"
                    },
                    {
                      "url": "day",
                      "valueCode": "sun"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "realizationMode": "roundtrip"
    },
    "callbackDefaults": true,
    "importCallbacks": true,
    "importPreview": true,
    "callbackOptions": {
      "realizationMode": "roundtrip"
    }
  },
  {
    "id": "compact-import-weekly",
    "finding": "I06",
    "expected": {
      "kind": "compact",
      "cadence": "weekly"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 3,
            "period": 1,
            "periodUnit": "wk",
            "timeOfDay": [
              "08:00:00"
            ],
            "dayOfWeek": [
              "mon",
              "wed",
              "fri"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "sat"
              },
              {
                "url": "day",
                "valueCode": "sun"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 3,
                  "period": 1,
                  "periodUnit": "wk",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "dayOfWeek": [
                    "mon",
                    "wed",
                    "fri"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
                  "extension": [
                    {
                      "url": "day",
                      "valueCode": "sat"
                    },
                    {
                      "url": "day",
                      "valueCode": "sun"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "realizationMode": "roundtrip"
    },
    "callbackDefaults": true,
    "importCallbacks": true,
    "importPreview": true,
    "callbackOptions": {
      "realizationMode": "roundtrip"
    }
  },
  {
    "id": "day-one-display-qualified",
    "finding": "I07",
    "expected": {
      "kind": "day-one",
      "mode": "qualified",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "first day of full menstrual flow (not spotting)"
      }
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
            "extension": [
              {
                "url": "day",
                "valueInteger": 2
              },
              {
                "url": "day",
                "valueInteger": 3
              },
              {
                "url": "day",
                "valueInteger": 4
              },
              {
                "url": "dayOneEvent",
                "valueCoding": {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "first day of full menstrual flow (not spotting)"
                }
              },
              {
                "url": "reason",
                "valueCode": "cycle-day eligibility"
              },
              {
                "url": "source",
                "valueString": ""
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "system": "http://snomed.info/sct",
                        "code": "769564007",
                        "display": "first day of full menstrual flow (not spotting)"
                      }
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    },
                    {
                      "url": "source",
                      "valueString": ""
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "day-one-display-translated",
    "finding": "I07",
    "expected": {
      "kind": "day-one",
      "mode": "translated",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "first day of full menstrual flow (not spotting)",
        "_display": {
          "extension": [
            {
              "url": "http://hl7.org/fhir/StructureDefinition/translation",
              "extension": [
                {
                  "url": "lang",
                  "valueCode": "th"
                },
                {
                  "url": "content",
                  "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                }
              ]
            }
          ]
        }
      }
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
            "extension": [
              {
                "url": "day",
                "valueInteger": 2
              },
              {
                "url": "day",
                "valueInteger": 3
              },
              {
                "url": "day",
                "valueInteger": 4
              },
              {
                "url": "dayOneEvent",
                "valueCoding": {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "first day of full menstrual flow (not spotting)",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                          }
                        ]
                      }
                    ]
                  }
                }
              },
              {
                "url": "reason",
                "valueCode": "cycle-day eligibility"
              },
              {
                "url": "source",
                "valueString": ""
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "system": "http://snomed.info/sct",
                        "code": "769564007",
                        "display": "first day of full menstrual flow (not spotting)",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "th"
                                },
                                {
                                  "url": "content",
                                  "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    },
                    {
                      "url": "source",
                      "valueString": ""
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "day-one-display-stock",
    "finding": "I07",
    "expected": {
      "kind": "day-one",
      "mode": "stock",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "Onset of menstrual cycle (qualifier value)"
      }
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
            "extension": [
              {
                "url": "day",
                "valueInteger": 2
              },
              {
                "url": "day",
                "valueInteger": 3
              },
              {
                "url": "day",
                "valueInteger": 4
              },
              {
                "url": "dayOneEvent",
                "valueCoding": {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "Onset of menstrual cycle (qualifier value)"
                }
              },
              {
                "url": "reason",
                "valueCode": "cycle-day eligibility"
              },
              {
                "url": "source",
                "valueString": ""
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "system": "http://snomed.info/sct",
                        "code": "769564007",
                        "display": "Onset of menstrual cycle (qualifier value)"
                      }
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    },
                    {
                      "url": "source",
                      "valueString": ""
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "translated-route-stock",
    "finding": "B01",
    "expected": {
      "kind": "route",
      "mode": "stock",
      "label": "IV"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "route": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "47625008",
              "display": "Intravenous route",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "en"
                      },
                      {
                        "url": "content",
                        "valueString": "IV"
                      }
                    ]
                  }
                ]
              }
            }
          ]
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "route": {
                "coding": [
                  {
                    "system": "http://snomed.info/sct",
                    "code": "47625008",
                    "display": "Intravenous route",
                    "_display": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "en"
                            },
                            {
                              "url": "content",
                              "valueString": "IV"
                            }
                          ]
                        }
                      ]
                    }
                  }
                ]
              }
            }
          ]
        }
      ]
    }
  },
  {
    "id": "translated-route-qualified",
    "finding": "B01",
    "expected": {
      "kind": "route",
      "mode": "qualified",
      "label": "through the existing central line"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "route": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "47625008",
              "display": "Intravenous route",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "en"
                      },
                      {
                        "url": "content",
                        "valueString": "through the existing central line"
                      }
                    ]
                  }
                ]
              }
            }
          ]
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "route": {
                "coding": [
                  {
                    "system": "http://snomed.info/sct",
                    "code": "47625008",
                    "display": "Intravenous route",
                    "_display": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "en"
                            },
                            {
                              "url": "content",
                              "valueString": "through the existing central line"
                            }
                          ]
                        }
                      ]
                    }
                  }
                ]
              }
            }
          ]
        }
      ]
    }
  },
  {
    "id": "configured-rinse-current-volume",
    "finding": "B06",
    "source": "Rinse 5 mL saline",
    "configureRinse": {
      "en": "Clinic rinse solution",
      "th": "น้ำยาล้างของคลินิก"
    },
    "expected": {
      "kind": "rinse-volume"
    }
  },
  {
    "id": "all-eye-items-exception-scope",
    "finding": "B07",
    "source": "Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye.",
    "memberPreviews": true,
    "expected": {
      "kind": "eye-items"
    }
  },
  {
    "id": "prn-located-paired",
    "finding": "B12",
    "expected": {
      "kind": "prn-pair",
      "mode": "paired",
      "status": "equivalent"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "asNeeded": true,
        "asNeededFor": [
          {
            "text": "itching at left knee",
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "418363000:363698007=82169009"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "asNeeded": true,
              "asNeededFor": [
                {
                  "text": "itching at left knee",
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "418363000:363698007=82169009"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tablet"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "pruritus at left knee",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000:363698007=82169009"
                }
              ]
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tablet"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "pruritus at left knee",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000:363698007=82169009"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "primaryLocale": "en",
        "otherLocale": "en-GB",
        "pairedText": [
          "stages[0].administrations[0].asNeededFor[0]"
        ]
      }
    }
  },
  {
    "id": "prn-located-translated",
    "finding": "B12",
    "expected": {
      "kind": "prn-pair",
      "mode": "translated",
      "status": "equivalent"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "asNeeded": true,
        "asNeededFor": [
          {
            "text": "itching at left knee",
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "418363000:363698007=82169009"
              }
            ],
            "_text": {
              "extension": [
                {
                  "url": "http://hl7.org/fhir/StructureDefinition/translation",
                  "extension": [
                    {
                      "url": "lang",
                      "valueCode": "en-GB"
                    },
                    {
                      "url": "content",
                      "valueString": "pruritus at left knee"
                    }
                  ]
                }
              ]
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "asNeeded": true,
              "asNeededFor": [
                {
                  "text": "itching at left knee",
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "418363000:363698007=82169009"
                    }
                  ],
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en-GB"
                          },
                          {
                            "url": "content",
                            "valueString": "pruritus at left knee"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tablet"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "pruritus at left knee",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000:363698007=82169009"
                }
              ]
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tablet"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "pruritus at left knee",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000:363698007=82169009"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "primaryLocale": "en",
        "otherLocale": "en-GB"
      }
    }
  },
  {
    "id": "prn-located-unpaired",
    "finding": "B12",
    "expected": {
      "kind": "prn-pair",
      "mode": "unpaired",
      "status": "different"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "asNeeded": true,
        "asNeededFor": [
          {
            "text": "itching at left knee",
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "418363000:363698007=82169009"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "asNeeded": true,
              "asNeededFor": [
                {
                  "text": "itching at left knee",
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "418363000:363698007=82169009"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tablet"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "pruritus at left knee",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000:363698007=82169009"
                }
              ]
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tablet"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "pruritus at left knee",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000:363698007=82169009"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "primaryLocale": "en",
        "otherLocale": "en-GB"
      }
    }
  },
  {
    "id": "stage-boundary-display-qualified",
    "finding": "B13",
    "expected": {
      "kind": "boundary",
      "mode": "qualified",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "first day of full menstrual flow (not spotting)"
      },
      "boundary": {
        "contextCode": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "769564007",
              "display": "first day of full menstrual flow (not spotting)"
            }
          ]
        },
        "offsetDuration": {
          "value": 2,
          "unit": "d",
          "system": "http://unitsofmeasure.org",
          "code": "d"
        }
      }
    },
    "r6": {
      "step": [
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "first day of full menstrual flow (not spotting)"
                }
              ]
            },
            "offsetDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "stage-boundary-display-translated",
    "finding": "B13",
    "expected": {
      "kind": "boundary",
      "mode": "translated",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "first day of full menstrual flow (not spotting)",
        "_display": {
          "extension": [
            {
              "url": "http://hl7.org/fhir/StructureDefinition/translation",
              "extension": [
                {
                  "url": "lang",
                  "valueCode": "th"
                },
                {
                  "url": "content",
                  "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                }
              ]
            }
          ]
        }
      },
      "boundary": {
        "contextCode": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "769564007",
              "display": "first day of full menstrual flow (not spotting)",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "th"
                      },
                      {
                        "url": "content",
                        "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                      }
                    ]
                  }
                ]
              }
            }
          ]
        },
        "offsetDuration": {
          "value": 2,
          "unit": "d",
          "system": "http://unitsofmeasure.org",
          "code": "d"
        }
      }
    },
    "r6": {
      "step": [
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "first day of full menstrual flow (not spotting)",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "offsetDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "stage-boundary-display-stock",
    "finding": "B13",
    "expected": {
      "kind": "boundary",
      "mode": "stock",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "Onset of menstrual cycle (qualifier value)"
      },
      "boundary": {
        "contextCode": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "769564007",
              "display": "Onset of menstrual cycle (qualifier value)"
            }
          ]
        },
        "offsetDuration": {
          "value": 2,
          "unit": "d",
          "system": "http://unitsofmeasure.org",
          "code": "d"
        }
      }
    },
    "r6": {
      "step": [
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "Onset of menstrual cycle (qualifier value)"
                }
              ]
            },
            "offsetDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "prn-located-qualified-head-paired",
    "finding": "B12",
    "expected": {
      "kind": "prn-pair",
      "mode": "paired",
      "status": "different"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "asNeeded": true,
        "asNeededFor": [
          {
            "text": "Pain at left knee",
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "22253000:363698007=82169009"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "asNeeded": true,
              "asNeededFor": [
                {
                  "text": "Pain at left knee",
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "22253000:363698007=82169009"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tablet"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "Pain while resting at left knee",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "22253000:363698007=82169009"
                }
              ]
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tablet"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "Pain while resting at left knee",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "22253000:363698007=82169009"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "primaryLocale": "en",
        "otherLocale": "en-GB",
        "pairedText": [
          "stages[0].administrations[0].asNeededFor[0]"
        ]
      }
    }
  },
  {
    "id": "prn-located-qualified-head-translated",
    "finding": "B12",
    "expected": {
      "kind": "prn-pair",
      "mode": "translated",
      "status": "different"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "asNeeded": true,
        "asNeededFor": [
          {
            "text": "Pain at left knee",
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "22253000:363698007=82169009"
              }
            ],
            "_text": {
              "extension": [
                {
                  "url": "http://hl7.org/fhir/StructureDefinition/translation",
                  "extension": [
                    {
                      "url": "lang",
                      "valueCode": "en-GB"
                    },
                    {
                      "url": "content",
                      "valueString": "Pain while resting at left knee"
                    }
                  ]
                }
              ]
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "asNeeded": true,
              "asNeededFor": [
                {
                  "text": "Pain at left knee",
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "22253000:363698007=82169009"
                    }
                  ],
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en-GB"
                          },
                          {
                            "url": "content",
                            "valueString": "Pain while resting at left knee"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tablet"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "Pain while resting at left knee",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "22253000:363698007=82169009"
                }
              ]
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tablet"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "Pain while resting at left knee",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "22253000:363698007=82169009"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "primaryLocale": "en",
        "otherLocale": "en-GB"
      }
    }
  }
];
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const currentDirection = (text: string, locale: string): string => {
    const prefix = locale === "en" ? "Current: " : "ปัจจุบัน: ";
    const label = locale === "en" ? "; original directions: " : "; ข้อความเดิม: ";
    if (!text.startsWith(prefix)) return text;
    const end = text.indexOf(label);
    expect(end).toBeGreaterThan(prefix.length);
    expect(text.slice(end + label.length)).toBe("Rinse 5 mL saline.");
    return text.slice(prefix.length, end);
  };
  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const savedFixture = structuredClone(fixture);
    const parsed = fixture.source === undefined ? undefined : release625031.parseSig(fixture.source);
    const parsedBefore = parsed && structuredClone(parsed);
    let inputs: Array<[string, any]>;
    if (parsed && fixture.configureRinse) {
      const native = structuredClone(release625031.importCanonicalCourse(parsed));
      native.stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args
        .find(arg => arg.role === "object")!.i18n = structuredClone(fixture.configureRinse);
      const projection = release625031.projectCanonicalCourse(native);
      inputs = [["native", native], ["R5", fresh(projection.fhir)], ["R6", fresh(projection.fhirNext)]];
    } else if (parsed) {
      inputs = [["native", release625031.importCanonicalCourse(parsed)], ["R5", fresh(parsed.fhir)], ["R6", fresh(parsed.fhirNext)]];
    } else if (fixture.r5) {
      inputs = [["native", release625031.importCanonicalCourse(fresh(fixture.r5))], ["R5", fresh(fixture.r5)], ["R6", fresh(fixture.r6)]];
    } else {
      inputs = [["native", release625031.importCanonicalCourse(fresh(fixture.r6))],
        ["R5", fresh(release625031.toFhirR5Dosages(fresh(fixture.r6)))], ["R6", fresh(fixture.r6)]];
    }
    for (const [kind, input] of inputs) {
      const before = structuredClone(input), course = release625031.importCanonicalCourse(input);
      const courseBefore = structuredClone(course), member = course.stages[0].administrations[0];
      const texts: Record<string, Record<string, string>> = {};
      for (const locale of ["en", "th"]) {
        texts[locale] = {};
        for (const style of ["short", "long"] as const)
          texts[locale][style] = release625031.formatSig(input, style, { locale, realizationMode: "normalized" });
      }
      const expected = fixture.expected;
      if (expected.kind === "compact") {
        expect(member.excludedWeekdays).toStrictEqual(["sat", "sun"]);
        expect(member.schedule!.recurrence!.dayOfWeek).toStrictEqual(
          expected.cadence === "daily" ? ["mon", "tue", "wed", "thu", "fri"] : ["mon", "wed", "fri"]);
        for (const locale of ["en", "th"] as const) {
          const baseOptions = { locale, realizationMode: "roundtrip" as const };
          const plain = { short: release625031.formatSig(input, "short", baseOptions),
            long: release625031.formatSig(input, "long", baseOptions) };
          if (expected.cadence === "daily") {
            expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
            for (const preview of [plain.short, plain.long])
              expect(preview).toMatch(locale === "en" ? /(?:\bonce daily\b|(?<![\d.])1x\/d\b)/iu : /วันละ(?:ครั้ง|หนึ่งครั้ง|\s*1\s*ครั้ง)/u);
          } else {
            expect(plain.short).toMatch(locale === "en" ? /Mon.*Wed.*Fri/iu : /จันทร์.*พุธ.*ศุกร์/u);
            expect(plain.long).toMatch(locale === "en" ? /Monday.*Wednesday.*Friday/iu : /จันทร์.*พุธ.*ศุกร์/u);
            expect(member.schedule?.recurrence).toMatchObject({ frequency: 3, period: 1, periodUnit: "wk" });
            for (const preview of [plain.short, plain.long]) {
              expect(preview).toMatch(locale === "en" ? /(?<![\d.])3\s*(?:times\s+weekly|x\/1wk)\b/iu
                : /(?:สัปดาห์ละ\s*3\s*ครั้ง|(?<![\d.])3\s*ครั้ง\s*(?:ต่อ|\/)?สัปดาห์)/u);
            }
          }
          for (const style of ["short", "long"] as const) for (const mode of ["short", "empty", "sentinel"] as const) {
            let calls = 0;
            const callback = (context: any) => {
              calls++;
              const savedClause = structuredClone(context.clause);
              expect(context.defaultText).toBe(plain[style]);
              expect(context.formatDefault("short")).toBe(plain.short);
              expect(context.formatDefault("long")).toBe(plain.long);
              expect(context.formatDefault("short")).toContain(locale === "en" ? "except Saturday and Sunday" : "ยกเว้น");
              expect(context.clause).toStrictEqual(savedClause);
              return mode === "short" ? context.formatDefault("short") : mode === "empty" ? "" : "Clinic-selected complete instruction.";
            };
            const options: any = { ...baseOptions, i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
            const expectedReturn = mode === "short" ? plain.short : mode === "empty" ? "" : "Clinic-selected complete instruction.";
            const savedOptions = { ...options, i18n: { ...options.i18n } };
            expect(release625031.formatSig(input, style, options)).toBe(expectedReturn);
            expect(calls).toBe(1); expect(options).toStrictEqual(savedOptions);
            if (kind === "R5") {
              calls = 0;
              const imported = release625031.fromFhirDosage(input[0], options);
              expect(imported[style === "short" ? "shortText" : "longText"]).toBe(expectedReturn);
              expect(calls).toBe(1); expect(options).toStrictEqual(savedOptions);
            }
          }
        }
      } else if (expected.kind === "day-one" || expected.kind === "boundary") {
        if (expected.kind === "day-one") {
          expect(member.cycleDays?.days).toStrictEqual([2, 3, 4]);
          expect(member.cycleDays?.dayOneEvent).toMatchObject(expected.event);
          expect(member.cycleDays?.dayOneSourceText).toBeUndefined();
        } else {
          expect(course.stages[0].start?.contextCode?.coding?.[0]).toMatchObject(expected.event);
          expect(course.stages[0].start?.displacement).toMatchObject({ value: 2, unit: "d", system: "http://unitsofmeasure.org", code: "d" });
          const start = release625031.projectCanonicalCourse(course).fhirNext.step![0].start;
          expect(start?.contextCode).toEqual(expected.boundary.contextCode);
          expect(start?.offsetDuration).toEqual(expected.boundary.offsetDuration);
        }
        for (const style of ["short", "long"] as const) {
          expect(texts.en[style]).toContain(expected.mode === "stock" ? "the first day of menstruation" : expected.qualified);
          expect(texts.th[style]).toContain(expected.mode === "stock" ? "วันแรกที่ประจำเดือนมา"
            : expected.mode === "translated" ? expected.thai : expected.qualified);
          if (expected.mode !== "stock") expect(texts.en[style].split(expected.qualified)).toHaveLength(2);
          if (expected.kind === "boundary") {
            const english = expected.mode === "stock" ? "the first day of menstruation" : expected.qualified;
            const event = expected.mode === "stock" ? "วันแรกที่ประจำเดือนมา"
              : expected.mode === "translated" ? expected.thai : expected.qualified;
            const displacement = texts.en[style].match(/(?<![\d.,+−-])2 days after (.+)/iu);
            expect(displacement?.[1].startsWith(english)).toBe(true);
            const thai = texts.th[style].replace(/\s+/gu, "").match(/(?<![\d.,+−-])2วันหลัง(.+)/u);
            expect(thai?.[1].startsWith(event.replace(/\s+/gu, ""))).toBe(true);
          }
        }
        expect(release625031.hasUntranslatedText(input, "th")).toBe(expected.mode === "qualified");
      } else if (expected.kind === "route") {
        expect(member.route).toEqual(fixture.r5[0].route);
        expect(texts.en.short.match(/\bIV\b/gu)).toHaveLength(1);
        if (expected.mode === "qualified") for (const style of ["short", "long"] as const)
          expect(texts.en[style]).toContain(expected.label);
        else {
          expect(texts.en.short).not.toContain("IV IV");
          expect(texts.en.long).not.toContain("IV IV");
        }
      } else if (expected.kind === "rinse-volume") {
        expect(member.amounts![0].quantity).toMatchObject({ value: 5, unit: "mL" });
        for (const locale of ["en", "th"]) {
          const current = currentDirection(texts[locale].long, locale);
          expect(current).toContain(fixture.configureRinse[locale]);
          const volumes = Array.from(current.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:mL|มิลลิลิตร|มล\.)/gu), match => Number(match[1]));
          expect(volumes).toStrictEqual([5]);
        }
      } else if (expected.kind === "eye-items") {
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(4);
        const sides = ["left", "left", "right", "right"];
        for (let i = 0; i < 4; i++) {
          const single = { kind: "course" as const, stages: [{ administrations: [members[i]] }] };
          expect(members[i].target?.text).toBe(sides[i] + " eye");
          for (const locale of ["en", "th"]) {
            const text = release625031.formatSig(single, "short", { locale, realizationMode: "normalized" });
            const exception = locale === "en" ? /\bunless\s+(?:eye pain|pain in (?:the )?eye)\b/iu : /เว้นแต่\s*ปวดตา/u;
            if (sides[i] === "right") expect(text).toMatch(exception);
            else expect(text).not.toMatch(exception);
          }
        }
      } else if (expected.kind === "prn-pair") {
        const other = kind === "native" ? release625031.importCanonicalCourse(fresh(fixture.prnPair.r5))
          : fresh(kind === "R5" ? fixture.prnPair.r5 : fixture.prnPair.r6);
        const otherBefore = structuredClone(other), options = structuredClone(fixture.prnPair.options), optionsBefore = structuredClone(options);
        const compared = release625031.compareDosages(input, other, options);
        expect(compared.status).toBe(expected.status);
        expect(release625031.areDosagesEquivalent(input, other, options)).toBe(expected.status === "equivalent");
        expect(other).toStrictEqual(otherBefore); expect(options).toStrictEqual(optionsBefore);
      }
      expect(input).toStrictEqual(before); expect(course).toStrictEqual(courseBefore);
    }
    if (fixture.expected.kind === "eye-items") {
      expect(parsed!.items).toHaveLength(4);
      const sides = ["left", "left", "right", "right"];
      for (let i = 0; i < 4; i++) {
        expect(parsed!.items[i].shortText).toContain(sides[i] + " eye");
        const timing = i % 2 === 0 ? /\b30 minutes before breakfast\b/iu
          : /\b(?:60 minutes|1 hour) after breakfast\b/iu;
        expect(parsed!.items[i].shortText).toMatch(timing);
        expect(parsed!.items[i].shortText.match(/\bbreakfast\b/giu)).toHaveLength(1);
        const exception = /\bunless\s+(?:eye pain|pain in (?:the )?eye)\b/iu;
        if (sides[i] === "right") expect(parsed!.items[i].shortText).toMatch(exception);
        else expect(parsed!.items[i].shortText).not.toMatch(exception);
      }
    }
    if (parsed) expect(parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(savedFixture);
  });
});

// FULL6254296665: supported source windows, selected wording and typed state meaning.
import * as release625429 from "../src/index";
describe("FULL6254296665 Release selected wording and typed-state contracts", () => {
  const fixtures: any[] = [
  {
    "id": "ordinary-civil-day-window-control",
    "finding": "I01",
    "r6": {
      "step": [
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "treatment-day-start"
                }
              ]
            },
            "offsetDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  }
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "queryOptions": {
      "eventClock": {
        "CM": "08:00",
        "CV": "23:30",
        "HS": "22:00"
      }
    },
    "expected": {
      "kind": "stage-window",
      "sourceDay": false,
      "explicitActualEnd": false,
      "inferredAdministrationDayOnlyAllowed": true,
      "sourceEventOverhang": null,
      "ordinaryHeading": "On day 2 only:"
    }
  },
  {
    "id": "rate-translation-only",
    "finding": "B01",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "type": {
                    "_text": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "en-GB"
                            },
                            {
                              "url": "content",
                              "valueString": "For the loading dose only"
                            }
                          ]
                        }
                      ]
                    }
                  },
                  "rateQuantity": {
                    "value": 25,
                    "unit": "mL/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mL/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en-GB"
    },
    "expected": {
      "kind": "rate-role",
      "selected": "For the loading dose only",
      "value": 25,
      "unit": "mL/h"
    }
  },
  {
    "id": "rate-no-role-wording-control",
    "finding": "B01",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "type": {},
                  "rateQuantity": {
                    "value": 25,
                    "unit": "mL/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mL/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en-GB"
    },
    "expected": {
      "kind": "rate-role",
      "selected": null,
      "value": 25,
      "unit": "mL/h"
    }
  },
  {
    "id": "rate-source-and-selected-translation-control",
    "finding": "B01",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "type": {
                    "text": "Clinic loading infusion",
                    "_text": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "en-GB"
                            },
                            {
                              "url": "content",
                              "valueString": "For the loading dose only"
                            }
                          ]
                        }
                      ]
                    }
                  },
                  "rateQuantity": {
                    "value": 25,
                    "unit": "mL/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mL/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en-GB"
    },
    "expected": {
      "kind": "rate-role",
      "selected": "For the loading dose only",
      "value": 25,
      "unit": "mL/h"
    }
  },
  {
    "id": "cycle-identical-qualified-display",
    "finding": "B06",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "display": "first day of full menstrual flow (not spotting)",
                        "system": "http://snomed.info/sct",
                        "code": "769564007"
                      }
                    },
                    {
                      "url": "dayOneSource",
                      "valueString": "first day of full menstrual flow (not spotting)"
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "cycle",
      "qualifiedDisplay": "first day of full menstrual flow (not spotting)",
      "sourceText": "first day of full menstrual flow (not spotting)",
      "sameWholeWording": true,
      "translation": null
    }
  },
  {
    "id": "cycle-independent-qualified-source-control",
    "finding": "B06",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "display": "Onset of menstrual cycle (qualifier value)",
                        "system": "http://snomed.info/sct",
                        "code": "769564007"
                      }
                    },
                    {
                      "url": "dayOneSource",
                      "valueString": "first day of full menstrual flow (not spotting)"
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "cycle",
      "qualifiedDisplay": "Onset of menstrual cycle (qualifier value)",
      "sourceText": "first day of full menstrual flow (not spotting)",
      "sameWholeWording": false,
      "translation": null
    }
  },
  {
    "id": "cycle-qualified-display-selected-translation-control",
    "finding": "B06",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "display": "first day of full menstrual flow (not spotting)",
                        "system": "http://snomed.info/sct",
                        "code": "769564007",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "en"
                                },
                                {
                                  "url": "content",
                                  "valueString": "clinic-selected complete onset definition"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    },
                    {
                      "url": "dayOneSource",
                      "valueString": "first day of full menstrual flow (not spotting)"
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "cycle",
      "qualifiedDisplay": "first day of full menstrual flow (not spotting)",
      "sourceText": "first day of full menstrual flow (not spotting)",
      "sameWholeWording": true,
      "translation": "clinic-selected complete onset definition"
    }
  },
  {
    "id": "cycle-display-only-stock-alias-control",
    "finding": "B06",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "display": "Onset of menstrual cycle (qualifier value)"
                      }
                    },
                    {
                      "url": "dayOneSource",
                      "valueString": "Onset of menstrual cycle (qualifier value)"
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "cycle",
      "qualifiedDisplay": "Onset of menstrual cycle (qualifier value)",
      "sourceText": "Onset of menstrual cycle (qualifier value)",
      "sameWholeWording": true,
      "translation": null
    }
  },
  {
    "id": "labels-only-fallback-audit",
    "finding": "B07",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "labelRegistration": {
      "locale": "x-625429-labels",
      "doseUnitLabels": {
        "tab": {
          "short": "registered-tab",
          "long": "registered tablet"
        }
      }
    },
    "formatOptions": {
      "locale": "x-625429-labels"
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "x-625429-labels"
    ],
    "expected": {
      "kind": "active-unit-audit",
      "locale": "x-625429-labels",
      "untranslated": true,
      "reason": "Labels-only registration does not provide the quantity renderer; active native fallback is English.",
      "callbackWholeReturnsPreserved": true
    }
  },
  {
    "id": "stock-thai-unit-owner-control",
    "finding": "B07",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "th"
    },
    "callbackDefaults": true,
    "expected": {
      "kind": "active-unit-audit",
      "locale": "th",
      "untranslated": false,
      "callbackWholeReturnsPreserved": true
    }
  },
  {
    "id": "state-one-sided-stock-wording",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "equivalent",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      }
    }
  },
  {
    "id": "state-no-wording-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "equivalent",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      }
    }
  },
  {
    "id": "state-different-name-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "rash",
        "text": "rash",
        "expected": true
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "different",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "rash",
        "text": "rash",
        "expected": true
      }
    }
  },
  {
    "id": "state-different-expected-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": false
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "different",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": false
      }
    }
  },
  {
    "id": "state-different-aspect-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          },
          "aspect": "persists"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          },
          "aspect": "worsens"
        }
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "different",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          },
          "aspect": "persists"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          },
          "aspect": "worsens"
        }
      }
    }
  },
  {
    "id": "state-conflicting-coded-wording-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "271807003",
            "display": "Rash"
          }
        }
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "different",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "271807003",
            "display": "Rash"
          }
        }
      }
    }
  },
  {
    "id": "state-explicit-finding-one-side-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "different",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      }
    }
  },
  {
    "id": "state-same-explicit-finding-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "equivalent",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      }
    }
  }
];
  const query = {"orderedAt": "2027-01-01T00:00:00Z", "from": "2027-01-01T00:00:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CM": "08:00", "CV": "18:00", "HS": "22:00"}, "frequencyDefaults": {"byFrequency": {"freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"]}}};
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const count = (text: string, phrase: string) => text.split(phrase).length - 1;
  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const fixtureBefore = structuredClone(fixture);
    if (fixture.labelRegistration) {
      const registration = structuredClone(fixture.labelRegistration), saved = structuredClone(registration);
      release625429.registerSigLocalization(registration);
      expect(registration).toStrictEqual(saved);
    }
    let inputs: Array<["native" | "R5" | "R6", any]>, paired: any;
    if (fixture.conditionPair) {
      const left = fresh(fixture.r5), right = fresh(fixture.r5);
      const leftCondition = structuredClone(fixture.conditionPair.left);
      const rightCondition = structuredClone(fixture.conditionPair.right);
      release625429.setDosageCondition(left[0], leftCondition);
      release625429.setDosageCondition(right[0], rightCondition);
      expect(leftCondition).toStrictEqual(fixture.conditionPair.left);
      expect(rightCondition).toStrictEqual(fixture.conditionPair.right);
      const native = release625429.importCanonicalCourse(left), other = release625429.importCanonicalCourse(right);
      inputs = [["native", native], ["R5", fresh(left)], ["R6", fresh(release625429.projectCanonicalCourse(native).fhirNext)]];
      paired = { native: other, R5: fresh(right), R6: fresh(release625429.projectCanonicalCourse(other).fhirNext) };
    } else {
      inputs = [["native", release625429.importCanonicalCourse(fresh(fixture.r6))],
        ["R5", fresh(release625429.toFhirR5Dosages(fresh(fixture.r6)))], ["R6", fresh(fixture.r6)]];
    }
    for (const [kind, input] of inputs) {
      const inputBefore = structuredClone(input);
      const course = release625429.importCanonicalCourse(input), courseBefore = structuredClone(course);
      const member = course.stages[0].administrations[0], stage = course.stages[0];
      const texts: Record<string, { short: string; long: string }> = {};
      for (const locale of ["en", "th"]) {
        const options = { locale, realizationMode: "normalized" as const }, optionsBefore = structuredClone(options);
        texts[locale] = {
          short: release625429.formatSig(input, "short", options),
          long: release625429.formatSig(input, "long", options)
        };
        expect(options).toStrictEqual(optionsBefore);
      }
      if (fixture.finding === "I01") {
        expect(stage.start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 1, code: "d" } });
        expect(member.schedule?.recurrence?.courseLength).toMatchObject({ value: 1, code: "d" });
        expect(stage.end).toBeUndefined();
        for (const style of ["short", "long"] as const) {
          expect(texts.en[style]).toContain("On the next day (day 2 only):");
          expect(texts.th[style]).toContain("ในวันถัดไป (เฉพาะวันที่ 2):");
        }
        const options = { ...structuredClone(query), ...structuredClone(fixture.queryOptions ?? {}) };
        const optionsBefore = structuredClone(options);
        const expected = ["2027-01-02T23:30:00+00:00"];
        expect(release625429.nextDueDoses(input, options)).toStrictEqual(expected);
        expect(release625429.nextDueDosesDetailed(input, options).map(value => value.time)).toStrictEqual(expected);
        expect(options).toStrictEqual(optionsBefore);
      } else if (fixture.finding === "B01") {
        expect(member.amounts?.[0].rate).toMatchObject({ value: 25, unit: "mL/h", system: "http://unitsofmeasure.org", code: "mL/h" });
        for (const style of ["short", "long"] as const) {
          const options = { locale: "en-GB", realizationMode: "normalized" as const }, saved = structuredClone(options);
          const text = release625429.formatSig(input, style, options);
          if (fixture.expected.selected) {
            expect(text).toContain("Rate (For the loading dose only): 25 mL/h");
            expect(count(text, "For the loading dose only")).toBe(1);
          } else {
            expect(text).toContain("Rate: 25 mL/h");
            expect(text).not.toContain("loading dose");
          }
          expect(options).toStrictEqual(saved);
        }
        expect(release625429.hasUntranslatedText(input, "en-GB")).toBe(false);
      } else if (fixture.finding === "B06") {
        expect(member.cycleDays?.days).toStrictEqual([2, 3, 4]);
        expect(member.cycleDays?.dayOneSourceText).toBe(fixture.expected.sourceText);
        expect(member.cycleDays?.dayOneEvent?.display).toBe(fixture.expected.qualifiedDisplay);
        for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
          const text = texts[locale][style];
          if (fixture.expected.translation && locale === "en") {
            expect(text).toContain("Count " + fixture.expected.translation + " as day 1");
            expect(count(text, fixture.expected.translation)).toBe(1);
            expect(text).not.toContain(fixture.expected.sourceText);
          } else expect(count(text, fixture.expected.sourceText)).toBe(1);
        }
        if (fixture.id === "cycle-independent-qualified-source-control") {
          expect(texts.en.long).toContain("Count the first day of menstruation as day 1; " + fixture.expected.sourceText);
          expect(texts.th.long).toContain("นับวันแรกที่ประจำเดือนมาเป็นวันที่ 1; " + fixture.expected.sourceText);
        }
      } else if (fixture.finding === "B07") {
        const locale = fixture.expected.locale, options = { locale, realizationMode: "normalized" as const };
        expect(release625429.hasUntranslatedText(input, locale)).toBe(fixture.expected.untranslated);
        if (fixture.labelRegistration) {
          expect(release625429.resolveSigLocalization(locale)?.doseUnitLabels).toStrictEqual(fixture.labelRegistration.doseUnitLabels);
          expect(release625429.formatSig(input, "short", options)).toBe("1 tab 1x/d 08:00");
          expect(release625429.formatSig(input, "long", options)).toBe("Use 1 tablet once daily at 8:00 am.");
        } else {
          expect(release625429.formatSig(input, "short", options)).toBe("1 เม็ด วันละครั้ง 08:00");
          expect(release625429.formatSig(input, "long", options)).toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00.");
        }
      } else if (fixture.finding === "B17") {
        expect(member.predicate).toMatchObject(fixture.conditionPair.left);
        const other = paired[kind], otherBefore = structuredClone(other);
        const options = structuredClone(fixture.conditionPair.options), optionsBefore = structuredClone(options);
        const result = release625429.compareDosages(input, other, options);
        expect(result.status, JSON.stringify(result.differences)).toBe(fixture.expected.status);
        expect(release625429.areDosagesEquivalent(input, other, options)).toBe(fixture.expected.status === "equivalent");
        expect(other).toStrictEqual(otherBefore);
        expect(options).toStrictEqual(optionsBefore);
      }
      if (fixture.callbackDefaults)
        for (const locale of fixture.callbackLocales ?? ["en", "th"]) for (const style of ["short", "long"] as const)
          for (const mode of ["short", "empty", "sentinel"]) {
            let calls = 0, returned: string | undefined;
            const callback = (context: any) => {
              calls++;
              const clause = context.clause, saved = structuredClone(clause);
              const short = context.formatDefault("short"), long = context.formatDefault("long");
              const again = context.formatDefault(style);
              expect(context.defaultText).toBe(again);
              expect(context.style).toBe(style);
              expect(context.clause).toBe(clause);
              expect(clause).toStrictEqual(saved);
              expect(short).toBe((texts[locale] ?? texts.en).short);
              expect(long).toBe((texts[locale] ?? texts.en).long);
              returned = mode === "short" ? short : mode === "empty" ? "" : "Clinic-selected complete instruction.";
              return returned;
            };
            const options = { locale, realizationMode: "normalized" as const,
              i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
            const optionsBefore = { ...options, i18n: { ...options.i18n } };
            expect(release625429.formatSig(input, style, options)).toBe(returned);
            expect(calls).toBe(1);
            expect(options).toStrictEqual(optionsBefore);
          }
      expect(input).toStrictEqual(inputBefore);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});

describe("FULL625815 provider-owned clock and workflow facts", () => {
  it("B02 retains selected Thai suffix extents and an external canonical clock", () => {
    for (const [source, expected] of [["8 น.", "08:00:00"], ["20 นาฬิกา", "20:00:00"], ["08:00 นาฬิกา", "08:00:00"]] as const) {
      const tokens = lexInput(source, { locale: "th" });
      const before = structuredClone(tokens);
      const suffix = tokens.findIndex(token => token.clockSuffixLength !== undefined);
      expect(suffix).toBe(1);
      expect(tokens[suffix].clockSuffixLength).toBe(tokens.length - suffix);
      const clock = parseClockAt(tokens, 0);
      expect(clock?.value).toBe(expected);
      expect(clock?.tokens).toStrictEqual(tokens);
      expect(source.slice(clock!.tokens[0].sourceStart, clock!.tokens[clock!.tokens.length - 1].sourceEnd)).toBe(source);
      expect(tokens).toStrictEqual(before);
    }
    const slashSource = "รับประทาน 1 เม็ด เวลา 08:00 นาฬิกา/20 นาฬิกา";
    const slashParsed = parseSig(slashSource, { locale: "th" });
    for (const input of [slashParsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(slashParsed.fhir, slashParsed.course))),
      JSON.parse(JSON.stringify(slashParsed.fhirNext))]) {
      const snapshot = structuredClone(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toStrictEqual(["08:00:00", "20:00:00"]);
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", timeZone: "UTC", durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(input).toStrictEqual(snapshot);
    }
    const original = getMedicationLexerLocalePack("en")!;
    try {
      registerMedicationLexerLocalePack({ ...original, apply(tokens, source) {
        return original.apply(tokens, source).map(token => token.lower === "octoclock"
          ? { ...token, canonical: "08:00:00" } : token);
      } });
      const source = "Take 1 tablet at octoclock";
      const tokens = lexInput(source, { locale: "en" });
      const selected = tokens.findIndex(token => token.original === "octoclock");
      const before = structuredClone(tokens);
      const clock = parseClockAt(tokens, selected);
      expect(clock?.value).toBe("08:00:00");
      expect(clock?.tokens).toStrictEqual([tokens[selected]]);
      expect(source.slice(tokens[selected].sourceStart, tokens[selected].sourceEnd)).toBe("octoclock");
      const parsed = parseSig(source, { locale: "en" });
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const snapshot = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.clocks).toStrictEqual(["08:00:00"]);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(input).toStrictEqual(snapshot);
      }
      expect(tokens).toStrictEqual(before);
    } finally { registerMedicationLexerLocalePack(original); }
  });

  it("B14 uses selected canonical phases while preserving complete Activity precedence", () => {
    const source = "end of dressing change";
    const tokens = lexInput(source, { locale: "en" });
    const before = structuredClone(tokens);
    expect(tokens[0]).toMatchObject({ original: "end", canonical: "end", sourceStart: 0, sourceEnd: 3 });
    expect(tokens[1]).toMatchObject({ original: "of", canonical: "of", sourceStart: 4, sourceEnd: 6 });
    expect(activityEventNominalAt({ tokens }, 0)).toMatchObject({
      start: 0, end: tokens.length, hasEventPhase: true
    });
    expect(tokens).toStrictEqual(before);
    const activitySource = "end of physiotherapy";
    const options: ParseOptions = { locale: "en", instructionConceptMap: {
      "end of physiotherapy": {
        role: AdviceArgumentRole.Activity, display: "end of physiotherapy",
        coding: { system: "https://example.test/procedures", code: "physiotherapy-completion" },
        i18n: { en: "end of physiotherapy", th: "สิ้นสุดกายภาพบำบัด" }
      }
    } };
    const activityTokens = lexInput(activitySource, options);
    expect(activityEventNominalAt({ tokens: activityTokens, options }, 0)).toMatchObject({
      start: 0, end: activityTokens.length, hasEventPhase: false,
      activity: { display: "end of physiotherapy",
        coding: { system: "https://example.test/procedures", code: "physiotherapy-completion" } }
    });
    const original = getMedicationLexerLocalePack("en")!;
    try {
      registerMedicationLexerLocalePack({ ...original, apply(input, text) {
        return original.apply(input, text).map(token => token.lower === "finishphase"
          ? { ...token, canonical: "end" } : token.lower === "linkphase"
            ? { ...token, canonical: "of" } : token);
      } });
      const externalSource = "finishphase linkphase dressing change";
      const external = lexInput(externalSource, { locale: "en" });
      const snapshot = structuredClone(external);
      expect(activityEventNominalAt({ tokens: external }, 0)).toMatchObject({
        start: 0, end: external.length, hasEventPhase: true
      });
      expect(external[0]).toMatchObject({ original: "finishphase", canonical: "end", sourceStart: 0, sourceEnd: 11 });
      expect(external[1]).toMatchObject({ original: "linkphase", canonical: "of", sourceStart: 12, sourceEnd: 21 });
      expect(external).toStrictEqual(snapshot);
    } finally { registerMedicationLexerLocalePack(original); }
  });
});


import { evaluateMedicationCondition as q626Evaluate, nextDueDoses as q626Due,
  nextDueDosesDetailed as q626Detailed } from "../src/index";

describe("FULL626347 selected provider and sequence ownership", () => {
  it("B02 requires provider canonical window facts and preserves the ordinary EN TH and explicit canonical contracts", () => {
    const source = "while awake";
    const raw = [
      { original: "while", lower: "while", index: 0, kind: LexKind.Word, sourceStart: 0, sourceEnd: 5, surfaceIndices: [0] },
      { original: "awake", lower: "awake", index: 1, kind: LexKind.Word, sourceStart: 6, sourceEnd: 11, surfaceIndices: [1] }
    ];
    const rawBefore = structuredClone(raw);
    expect(administrationWindowTemplateAt({ tokens: raw }, 0, "instruction")).toBeUndefined();
    expect(administrationWindowTemplateAt({ tokens: [{ ...raw[0], canonical: "while" }, raw[1]] }, 0, "instruction"))
      .toBeUndefined();
    const selected = getMedicationLexerLocalePack("en")!.apply(raw, source), selectedBefore = structuredClone(selected);
    expect(selected.map(token => token.canonical)).toStrictEqual(["while", "awake"]);
    expect(selected.map(token => ({ original: token.original, start: token.sourceStart, end: token.sourceEnd })))
      .toStrictEqual([{ original: "while", start: 0, end: 5 }, { original: "awake", start: 6, end: 11 }]);
    expect(administrationWindowTemplateAt({ tokens: selected }, 0, "instruction"))
      .toMatchObject({ parts: ["while", "awake"], eventWindow: { start: "WAKE", end: "HS" } });
    const external = [
      { ...raw[0], original: "wakewindow", lower: "wakewindow", canonical: "while", sourceEnd: 10 },
      { ...raw[1], canonical: "awake", sourceStart: 11, sourceEnd: 16 }
    ];
    expect(administrationWindowTemplateAt({ tokens: external }, 0, "instruction"))
      .toMatchObject({ parts: ["while", "awake"], eventWindow: { start: "WAKE", end: "HS" } });
    expect(raw).toStrictEqual(rawBefore);
    expect(selected).toStrictEqual(selectedBefore);
    const rows: Array<{ source: string; options: ParseOptions; lexerProvider?: { locale: string; canonical: Record<string, string> } }> = [
      { source: "Take 1 tablet every 4 hours while awake", options: { locale: "en" } },
      { source: "รับประทาน 1 เม็ด ทุก 4 ชั่วโมง ขณะตื่น", options: { locale: "th" } },
      { source: "Take 1 tablet every 4 hours wakewindow awake", options: { locale: "en" },
        lexerProvider: { locale: "en", canonical: { wakewindow: "while" } } }
    ];
    for (const row of rows) {
      const provider = row.lexerProvider;
      const previous = provider ? getMedicationLexerLocalePack(provider.locale) : undefined;
      try {
        if (provider) {
          expect(previous).toBeDefined();
          registerMedicationLexerLocalePack({ ...previous!, apply(tokens, source) {
            const savedTokens = structuredClone(tokens), base = previous!.apply(tokens, source);
            const output = base.map(token => {
              const canonical = provider.canonical[token.lower];
              return canonical === undefined ? token : { ...token, canonical };
            });
            expect(tokens).toStrictEqual(savedTokens);
            return output;
          } });
        }
        const optionsBefore = structuredClone(row.options), parsed = parseSig(row.source, row.options);
        expect(parsed.warnings).toStrictEqual([]);
        const saved = structuredClone(parsed);
        for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
          const before = structuredClone(input), course = importCanonicalCourse(input);
          expect(course.stages).toHaveLength(1);
          expect(course.stages[0].administrations).toHaveLength(1);
          const member = course.stages[0].administrations[0];
          expect(member.schedule?.recurrence).toMatchObject({ period: 4, periodUnit: "h", eventWindow: { start: "WAKE", end: "HS" } });
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
            .toBe("Take 1 tablet orally every 4 hours between after waking and bedtime. While awake.");
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
            .toBe("รับประทานครั้งละ 1 เม็ด ทุก 4 ชั่วโมง ระหว่างหลังตื่นนอนถึงก่อนนอน. ขณะตื่น.");
          const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
            timeZone: "UTC", limit: 4, eventClock: { WAKE: "07:00", HS: "22:00" } };
          const expected = ["07", "11", "15", "19"].map(hour => "2027-01-01T" + hour + ":00:00+00:00");
          expect(q626Due(input, query)).toStrictEqual(expected);
          expect(q626Detailed(input, query).map(dose => dose.time)).toStrictEqual(expected);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
            .toStrictEqual({ totalUnits: 8, unit: "tab", quantityKind: "scheduled" });
          expect(input).toStrictEqual(before);
        }
        expect(parsed).toStrictEqual(saved);
        expect(row.options).toStrictEqual(optionsBefore);
      } finally {
        if (previous) registerMedicationLexerLocalePack(previous);
      }
    }
  });

  it("B04 scopes a dotted colon-clock hold warning only to its selected morning administration", () => {
    for (const source of [
      "รับประทาน 1 เม็ด เวลา 8 น. และ 20 น. ถ้าเวียนหัว ให้งดยาเวลา 08:00 น.",
      "รับประทาน 1 เม็ด เวลา 8 น. และ 20 น. ถ้าเวียนหัว ให้งดยาเวลา 08:00 นาฬิกา"
    ]) {
      const parsed = parseSig(source, { locale: "th" }), original = structuredClone(parsed);
      expect(parsed.warnings).toStrictEqual([]);
      for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(2);
        const members = course.stages[0].administrations;
        const morning = members.find(member => member.schedule?.recurrence?.clocks?.includes("08:00:00"))!;
        const evening = members.find(member => member.schedule?.recurrence?.clocks?.includes("20:00:00"))!;
        expect(morning.schedule?.recurrence?.clocks).toStrictEqual(["08:00:00"]);
        expect(evening.schedule?.recurrence?.clocks).toStrictEqual(["20:00:00"]);
        expect(morning.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "เวียนหัว", expected: true } });
        expect(evening.predicate).toBeUndefined();
        expect(evening.syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "withhold-administration") ?? [])
          .toStrictEqual([]);
        const graph = morning.syntax?.instructionGraph;
        expect(graph?.actions).toHaveLength(1);
        expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.If, targetBindingComplete: true }));
        const time = graph?.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Time);
        expect(time).toMatchObject({ normalized: "08:00:00", relation: AdviceRelation.On });
        for (const dizzy of [false, true]) {
          const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
            evaluateCondition: (condition: Parameters<typeof q626Evaluate>[0]) => q626Evaluate(condition, { "เวียนหัว": dizzy }) };
          const expected = dizzy
            ? ["01", "02", "03", "04"].map(day => "2027-01-" + day + "T20:00:00+00:00")
            : ["01", "02"].flatMap(day => ["08", "20"].map(hour => "2027-01-" + day + "T" + hour + ":00:00+00:00"));
          expect(q626Due(input, query)).toStrictEqual(expected);
          const detailed = q626Detailed(input, query);
          expect(detailed.map(dose => dose.time)).toStrictEqual(expected);
          for (const dose of detailed) expect(dose.administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
            .toStrictEqual({ totalUnits: dizzy ? 2 : 4, unit: "tab", quantityKind: "scheduled" });
        }
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(th.startsWith("รับประทานครั้งละ 1 เม็ด เวลา 20:00")).toBe(true);
        expect(th).toContain("เวลา 08:00 เว้นแต่ เวียนศีรษะ");
        expect(th).toMatch(/ถ้าเวียนหัว[^.;]*งด[^.;]*เวลา\s*08:00(?![\d:])/u);
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
  });

  it("B05 ranks configured sequence aliases by canonical candidate before map order", () => {
    const authored: NonNullable<ParseOptions["instructionActionMap"]>[string] = {
      code: "authored-selection", display: "authored selection", procedural: true, acceptsAmount: true,
      argumentParser: "amount-duration", sequenceAliases: ["กิน"],
      coding: { system: "https://example.test/sequence-actions", code: "authored-selection" }
    };
    const canonical: NonNullable<ParseOptions["instructionActionMap"]>[string] = {
      code: "canonical-selection", display: "canonical selection", procedural: true, acceptsAmount: true,
      argumentParser: "amount-duration", sequenceAliases: ["take"],
      coding: { system: "https://example.test/sequence-actions", code: "canonical-selection" }
    };
    const candidates = ["take", "กิน"];
    for (const map of [{ authored, canonical }, { canonical, authored }]) {
      const before = structuredClone(map), candidateBefore = structuredClone(candidates);
      const selected = resolveMedicationInstructionActionCandidates(candidates, map, true)!;
      expect(selected.surface).toBe("take");
      expect(selected.definition.code).toBe("canonical-selection");
      expect(selected.definition.argumentParser).toBe("amount-duration");
      expect(selected.definition.coding).toStrictEqual({ system: "https://example.test/sequence-actions", code: "canonical-selection" });
      expect(map).toStrictEqual(before);
      expect(candidates).toStrictEqual(candidateBefore);
    }
    const fallback = resolveMedicationInstructionActionCandidates(candidates, { authored }, true)!;
    expect(fallback.surface).toBe("กิน");
    expect(fallback.definition.code).toBe("authored-selection");
    const later = { ...canonical, code: "later-canonical" };
    expect(resolveMedicationInstructionActionCandidates(candidates, { canonical, later }, true)?.definition.code)
      .toBe("canonical-selection");
  });
});


import * as release626347 from "../src/index";

describe("FULL6263473258 Release selected labels and effective timing", () => {
  const release626347Fixtures: any[] = [
  {
    "id": "O01-thai-site-stock",
    "finding": "O01",
    "r5": [
      {
        "method": {
          "text": "Apply"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "g"
            }
          }
        ],
        "site": {
          "text": "hand only",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "th"
                  },
                  {
                    "url": "content",
                    "valueString": "มือ"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Apply"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "g"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "hand only",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "มือ"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "site-modifier",
      "authoredSite": "hand only",
      "nominalHead": "มือ",
      "modifiers": [
        "only"
      ],
      "mode": "stock",
      "dose": {
        "value": 1,
        "unit": "g"
      }
    },
    "provider": {
      "kind": "body-site-nominal-modifiers",
      "locale": "th",
      "mode": "stock",
      "result": "ตำแหน่งมือเฉพาะที่คลินิกเลือก"
    }
  },
  {
    "id": "O01-thai-site-sentinel",
    "finding": "O01",
    "r5": [
      {
        "method": {
          "text": "Apply"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "g"
            }
          }
        ],
        "site": {
          "text": "hand only",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "th"
                  },
                  {
                    "url": "content",
                    "valueString": "มือ"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Apply"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "g"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "hand only",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "มือ"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "site-modifier",
      "authoredSite": "hand only",
      "nominalHead": "มือ",
      "modifiers": [
        "only"
      ],
      "mode": "sentinel",
      "dose": {
        "value": 1,
        "unit": "g"
      }
    },
    "provider": {
      "kind": "body-site-nominal-modifiers",
      "locale": "th",
      "mode": "sentinel",
      "result": "ตำแหน่งมือเฉพาะที่คลินิกเลือก"
    }
  },
  {
    "id": "O01-thai-site-missing",
    "finding": "O01",
    "r5": [
      {
        "method": {
          "text": "Apply"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "g"
            }
          }
        ],
        "site": {
          "text": "hand only",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "th"
                  },
                  {
                    "url": "content",
                    "valueString": "มือ"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Apply"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "g"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "hand only",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "มือ"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "site-modifier",
      "authoredSite": "hand only",
      "nominalHead": "มือ",
      "modifiers": [
        "only"
      ],
      "mode": "missing",
      "dose": {
        "value": 1,
        "unit": "g"
      }
    },
    "provider": {
      "kind": "body-site-nominal-modifiers",
      "locale": "th",
      "mode": "missing",
      "result": "ตำแหน่งมือเฉพาะที่คลินิกเลือก"
    }
  },
  {
    "id": "O01-thai-site-empty",
    "finding": "O01",
    "r5": [
      {
        "method": {
          "text": "Apply"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "g"
            }
          }
        ],
        "site": {
          "text": "hand only",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "th"
                  },
                  {
                    "url": "content",
                    "valueString": "มือ"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Apply"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "g"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "hand only",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "มือ"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "site-modifier",
      "authoredSite": "hand only",
      "nominalHead": "มือ",
      "modifiers": [
        "only"
      ],
      "mode": "empty",
      "dose": {
        "value": 1,
        "unit": "g"
      }
    },
    "provider": {
      "kind": "body-site-nominal-modifiers",
      "locale": "th",
      "mode": "empty",
      "result": "ตำแหน่งมือเฉพาะที่คลินิกเลือก"
    }
  },
  {
    "id": "O02-bedtime",
    "finding": "O02",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "HS"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "21029003",
                "display": "At bedtime"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "HS"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "21029003",
                      "display": "At bedtime"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "HS",
      "instructionCode": "21029003",
      "singleClinicalPosition": true,
      "clock": null,
      "timingCode": null,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  },
  {
    "id": "O02-bedtime-clock",
    "finding": "O02",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "HS"
            ],
            "timeOfDay": [
              "22:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "21029003",
                "display": "At bedtime"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "HS"
                  ],
                  "timeOfDay": [
                    "22:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "21029003",
                      "display": "At bedtime"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "HS",
      "instructionCode": "21029003",
      "singleClinicalPosition": true,
      "clock": "22:00:00",
      "timingCode": null,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  },
  {
    "id": "B16-morning",
    "finding": "B16",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "MORN"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "73775008",
                "display": "Morning"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "MORN"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "73775008",
                      "display": "Morning"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "MORN",
      "instructionCode": "73775008",
      "singleClinicalPosition": true,
      "clock": null,
      "timingCode": null,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  },
  {
    "id": "B18-morning-AM",
    "finding": "B18",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "MORN"
            ]
          },
          "code": {
            "coding": [
              {
                "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                "code": "AM"
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "73775008",
                "display": "Morning"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "MORN"
                  ]
                },
                "code": {
                  "coding": [
                    {
                      "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                      "code": "AM"
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "73775008",
                      "display": "Morning"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "MORN",
      "instructionCode": "73775008",
      "singleClinicalPosition": true,
      "clock": null,
      "timingCode": "AM",
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  },
  {
    "id": "B18-code-only-AM",
    "finding": "B18",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          },
          "code": {
            "coding": [
              {
                "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                "code": "AM"
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "73775008",
                "display": "Morning"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                },
                "code": {
                  "coding": [
                    {
                      "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                      "code": "AM"
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "73775008",
                      "display": "Morning"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "MORN",
      "instructionCode": "73775008",
      "singleClinicalPosition": true,
      "clock": null,
      "timingCode": "AM",
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  },
  {
    "id": "B08-label-without-text",
    "finding": "B08",
    "source": "Instill 1 drop into the left eye daily",
    "parseOptions": {
      "siteCodeSelections": {
        "canonical": "left eye",
        "resolution": {
          "coding": {
            "code": "81745001"
          },
          "i18n": {
            "en": "eye"
          }
        }
      }
    },
    "expected": {
      "kind": "selected-site",
      "i18n": {
        "en": "left eye"
      },
      "laterality": "left",
      "dose": {
        "value": 1,
        "unit": "drop"
      }
    }
  },
  {
    "id": "B08-label-with-text-control",
    "finding": "B08",
    "source": "Instill 1 drop into the left eye daily",
    "parseOptions": {
      "siteCodeSelections": {
        "canonical": "left eye",
        "resolution": {
          "coding": {
            "code": "81745001"
          },
          "i18n": {
            "en": "eye"
          },
          "text": "eye"
        }
      }
    },
    "expected": {
      "kind": "selected-site",
      "i18n": {
        "en": "left eye"
      },
      "laterality": "left",
      "dose": {
        "value": 1,
        "unit": "drop"
      }
    }
  },
  {
    "id": "B08-complete-label-control",
    "finding": "B08",
    "source": "Instill 1 drop into the left eye daily",
    "parseOptions": {
      "siteCodeSelections": {
        "canonical": "left eye",
        "resolution": {
          "coding": {
            "code": "81745001"
          },
          "i18n": {
            "en": "left eye"
          }
        }
      }
    },
    "expected": {
      "kind": "selected-site",
      "i18n": {
        "en": "left eye"
      },
      "laterality": "left",
      "dose": {
        "value": 1,
        "unit": "drop"
      }
    }
  },
  {
    "id": "B17-regional-long-site",
    "finding": "B17",
    "r5": [
      {
        "method": {
          "text": "Apply"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "g"
            }
          }
        ],
        "site": {
          "text": "left forearm",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "en"
                  },
                  {
                    "url": "content",
                    "valueString": "left forearm"
                  }
                ]
              },
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "en-GB"
                  },
                  {
                    "url": "content",
                    "valueString": "left forearm beside the blue mark"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Apply"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "g"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "left forearm",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en"
                          },
                          {
                            "url": "content",
                            "valueString": "left forearm"
                          }
                        ]
                      },
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en-GB"
                          },
                          {
                            "url": "content",
                            "valueString": "left forearm beside the blue mark"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "regional-site",
      "locale": "en-GB",
      "wording": "left forearm beside the blue mark",
      "dose": {
        "value": 1,
        "unit": "g"
      }
    },
    "formatOptions": {
      "locale": "en-GB"
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en-GB"
    ]
  },
  {
    "id": "B19-translation-only",
    "finding": "B19",
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "doseAndRate": [
                {
                  "doseExpression": {
                    "language": "text/fhirpath",
                    "name": "renal-dose-protocol",
                    "_description": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ดูแนวทางขนาดยาตามการทำงานของไต"
                            }
                          ]
                        }
                      ]
                    }
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "expression",
      "detail": "ดูแนวทางขนาดยาตามการทำงานของไต",
      "unevaluated": true,
      "noFabricatedDose": true
    }
  },
  {
    "id": "B19-scalar-control",
    "finding": "B19",
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "doseAndRate": [
                {
                  "doseExpression": {
                    "language": "text/fhirpath",
                    "name": "renal-dose-protocol",
                    "_description": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ดูแนวทางขนาดยาตามการทำงานของไต"
                            }
                          ]
                        }
                      ]
                    },
                    "description": "See renal dosing protocol"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "expression",
      "detail": "ดูแนวทางขนาดยาตามการทำงานของไต",
      "unevaluated": true,
      "noFabricatedDose": true
    }
  },
  {
    "id": "B19-expression-precedence-control",
    "finding": "B19",
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "doseAndRate": [
                {
                  "doseExpression": {
                    "language": "text/fhirpath",
                    "name": "renal-dose-protocol",
                    "_description": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ดูแนวทางขนาดยาตามการทำงานของไต"
                            }
                          ]
                        }
                      ]
                    },
                    "expression": "Protocol.Dose"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "expression",
      "detail": "Protocol.Dose",
      "unevaluated": true,
      "noFabricatedDose": true
    }
  },
  {
    "id": "B21-translated-first",
    "finding": "B21",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "route": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "26643006",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "th"
                      },
                      {
                        "url": "content",
                        "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                      }
                    ]
                  }
                ]
              }
            },
            {
              "system": "urn:clinic:route",
              "code": "oral",
              "display": "oral"
            }
          ]
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "route": {
                "coding": [
                  {
                    "system": "http://snomed.info/sct",
                    "code": "26643006",
                    "_display": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                            }
                          ]
                        }
                      ]
                    }
                  },
                  {
                    "system": "urn:clinic:route",
                    "code": "oral",
                    "display": "oral"
                  }
                ]
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "selected-route",
      "routeCode": "PO",
      "thai": "ทางปากด้วยกระบอกที่ให้มา",
      "wholeConcept": false,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "th"
    ]
  },
  {
    "id": "B21-translated-second",
    "finding": "B21",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "route": {
          "coding": [
            {
              "system": "urn:clinic:route",
              "code": "oral",
              "display": "oral"
            },
            {
              "system": "http://snomed.info/sct",
              "code": "26643006",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "th"
                      },
                      {
                        "url": "content",
                        "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                      }
                    ]
                  }
                ]
              }
            }
          ]
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "route": {
                "coding": [
                  {
                    "system": "urn:clinic:route",
                    "code": "oral",
                    "display": "oral"
                  },
                  {
                    "system": "http://snomed.info/sct",
                    "code": "26643006",
                    "_display": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                            }
                          ]
                        }
                      ]
                    }
                  }
                ]
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "selected-route",
      "routeCode": "PO",
      "thai": "ทางปากด้วยกระบอกที่ให้มา",
      "wholeConcept": false,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "th"
    ]
  },
  {
    "id": "B21-whole-concept-control",
    "finding": "B21",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "route": {
          "coding": [
            {
              "system": "urn:clinic:route",
              "code": "oral",
              "display": "oral"
            },
            {
              "system": "http://snomed.info/sct",
              "code": "26643006",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "th"
                      },
                      {
                        "url": "content",
                        "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                      }
                    ]
                  }
                ]
              }
            }
          ],
          "text": "Clinic-selected oral instruction",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "th"
                  },
                  {
                    "url": "content",
                    "valueString": "คำแนะนำการให้ยาทางปากของคลินิก"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "route": {
                "coding": [
                  {
                    "system": "urn:clinic:route",
                    "code": "oral",
                    "display": "oral"
                  },
                  {
                    "system": "http://snomed.info/sct",
                    "code": "26643006",
                    "_display": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                            }
                          ]
                        }
                      ]
                    }
                  }
                ],
                "text": "Clinic-selected oral instruction",
                "_text": {
                  "extension": [
                    {
                      "url": "http://hl7.org/fhir/StructureDefinition/translation",
                      "extension": [
                        {
                          "url": "lang",
                          "valueCode": "th"
                        },
                        {
                          "url": "content",
                          "valueString": "คำแนะนำการให้ยาทางปากของคลินิก"
                        }
                      ]
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "selected-route",
      "routeCode": "PO",
      "thai": "คำแนะนำการให้ยาทางปากของคลินิก",
      "wholeConcept": true,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "th"
    ]
  }
];

  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = {"orderedAt": "2027-01-01T00:00:00Z", "from": "2027-01-01T00:00:00Z", "timeZone": "UTC", "limit": 6, "eventClock": {"CM": "08:00", "CV": "18:00", "HS": "22:00", "MORN": "08:00"}, "frequencyDefaults": {"byFrequency": {"freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"]}}};
  for (const fixture of release626347Fixtures) it(fixture.id, () => {
    const fixtureBefore = structuredClone(fixture);
    const stock = fixture.provider ? release626347.getInstructionActionLocaleAdapter("th") : undefined;
    let selected: ReturnType<typeof release626347.getInstructionActionLocaleAdapter> | undefined;
    const modifierCalls: Array<{ args: unknown[]; after: unknown[]; arity: number; result: string }> = [];
    if (stock) {
      release626347.registerInstructionActionLocaleAdapter({ ...stock,
        bodySiteNominalModifiers: fixture.provider.mode === "missing" ? undefined : function(head: string, modifiers: readonly string[]) {
          const args = structuredClone(Array.from(arguments));
          const result = fixture.provider.mode === "sentinel" ? fixture.provider.result
            : fixture.provider.mode === "empty" ? ""
            : stock.bodySiteNominalModifiers!.call(this, head, modifiers);
          modifierCalls.push({ args, after: structuredClone(Array.from(arguments)),
            arity: arguments.length, result });
          return result;
        }
      });
      selected = release626347.getInstructionActionLocaleAdapter("th");
    }
    try {
      const parseOptions = structuredClone(fixture.parseOptions ?? {}), parseOptionsBefore = structuredClone(parseOptions);
      const parsed = fixture.source === undefined ? undefined : release626347.parseSig(fixture.source, parseOptions);
      const parsedBefore = parsed && structuredClone(parsed);
      const inputs: any[] = parsed
        ? [parsed.meta.canonical.course, fresh(release626347.toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]
        : fixture.r5
          ? [release626347.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)]
          : [release626347.importCanonicalCourse(fresh(fixture.r6)), fresh(release626347.toFhirR5Dosages(fresh(fixture.r6))), fresh(fixture.r6)];
      for (const input of inputs) {
        const before = structuredClone(input), course = release626347.importCanonicalCourse(input), courseBefore = structuredClone(course);
        const member = course.stages[0].administrations[0], expected = fixture.expected;
        const text = (locale: string, style: "short" | "long") =>
          release626347.formatSig(input, style, { locale, realizationMode: "normalized" });
        if (expected.dose) expect(member.amounts?.[0].quantity).toMatchObject(expected.dose);
        if (expected.kind === "site-modifier") {
          for (const style of ["short", "long"] as const) {
            expect(text("en", style)).toContain("hand only");
            const th = text("th", style);
            expect(th).toMatch(/(?<![\d.])1\s*g/u);
            if (expected.mode === "missing") {
              // No optional method: the complete authored nominal remains.
              expect(th).toContain("hand only");
              expect(th).not.toContain("มือเท่านั้น");
            } else if (expected.mode === "empty") {
              // A missing modifier fragment cannot veto the complete authored site.
              expect(th).toContain("hand only");
              expect(th).not.toContain("มือเท่านั้น");
            } else {
              const wording = expected.mode === "sentinel" ? fixture.provider.result : "มือเท่านั้น";
              expect(th.split(wording)).toHaveLength(2);
              if (expected.mode === "sentinel") expect(th).not.toContain("มือเท่านั้น");
            }
          }
        } else if (expected.kind === "single-position") {
          const projection = release626347.projectCanonicalCourse(course);
          for (const component of [projection.fhir[0], projection.fhirNext.step![0].component[0]]) {
            const timing = component.timing;
            if (expected.instructionCode) {
              const codes = component.additionalInstruction?.flatMap(item => item.coding ?? []);
              expect(codes).toContainEqual(expect.objectContaining({
                system: "http://snomed.info/sct", code: expected.instructionCode
              }));
            }
            if (expected.timingCode) {
              expect(timing?.code?.coding).toContainEqual(expect.objectContaining({
                system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: expected.timingCode
              }));
            }
            if (fixture.r5?.[0].timing?.repeat?.when?.length)
              expect(timing?.repeat?.when).toStrictEqual(fixture.r5[0].timing.repeat.when);
            if (expected.clock) {
              if (fixture.r5?.[0].timing?.repeat?.when?.length) {
                expect(timing?.repeat?.timeOfDay).toBeUndefined();
                expect(timing?.repeat?.extension?.filter(item =>
                  item.url === "urn:ezmedicationinput:StructureDefinition:medication-timing-additional-clock"
                ).map(item => item.valueTime)).toStrictEqual([expected.clock]);
              } else expect(timing?.repeat?.timeOfDay).toStrictEqual([expected.clock]);
            }
          }
          const en = text("en", "long"), th = text("th", "long");
          expect(en.match(expected.position === "HS" ? /at bedtime/g : /in the morning/g)).toHaveLength(1);
          expect(th.match(expected.position === "HS" ? /ก่อนนอน/g : /ตอนเช้า/g)).toHaveLength(1);
          expect(en).toContain("1 tablet");
          expect(th).toContain("1 เม็ด");
          expect(en).toContain("once daily");
          expect(th).toContain("วันละครั้ง");
          if (expected.clock) {
            expect(en.match(/10:00 pm/g)).toHaveLength(1);
            expect(th.match(/22:00/g)).toHaveLength(1);
          }
          expect(text("en", "short")).toContain(expected.position);
          expect(text("th", "short")).toContain(expected.position === "HS" ? "ก่อนนอน" : "ตอนเช้า");
        } else if (expected.kind === "selected-site") {
          expect(member.syntax?.site?.i18n).toMatchObject(expected.i18n);
          expect(member.syntax?.site?.text).toBe("left eye");
          expect(member.syntax?.site?.coding?.code).toBe("81745001");
          for (const style of ["short", "long"] as const) {
            expect(text("en", style)).toContain("left eye");
            expect(text("en", style)).not.toContain("left left");
            expect(text("th", style)).toContain("ตาซ้าย");
          }
        } else if (expected.kind === "regional-site") {
          for (const style of ["short", "long"] as const) {
            const options = { realizationMode: "normalized" as const, ...structuredClone(fixture.formatOptions) };
            const optionsBefore = structuredClone(options);
            expect(release626347.formatSig(input, style, options).split(expected.wording)).toHaveLength(2);
            expect(options).toStrictEqual(optionsBefore);
          }
          let calls = 0;
          const returned = release626347.formatSig(input, "long", {
            locale: expected.locale, realizationMode: "normalized", i18n: {
              formatLong: context => {
                calls++;
                const clauseBefore = structuredClone(context.clause);
                expect(context.defaultText).toContain(expected.wording);
                expect(context.formatDefault("long")).toBe(context.defaultText);
                expect(context.clause).toStrictEqual(clauseBefore);
                return "Clinic-selected complete regional instruction.";
              }
            }
          });
          expect(calls).toBe(1);
          expect(returned).toBe("Clinic-selected complete regional instruction.");
        } else if (expected.kind === "expression") {
          for (const style of ["short", "long"] as const) {
            const th = text("th", style);
            expect(th).toContain(expected.detail);
              expect(th).toMatch(/ยังคำนวณขนาดยาไม่ได้|ตรวจสอบ[^.]*ขนาดยา/u);
              expect(th).not.toContain("unevaluated dose expression");
          }
          expect(member.amounts?.[0].quantity).toBeUndefined();
          expect(member.amounts?.[0].expression).toStrictEqual(fixture.r6.step[0].component[0].doseAndRate[0].doseExpression);
          expect(release626347.nextDueDoses(input, structuredClone(query))).toStrictEqual([]);
          let error: any;
          try {
            release626347.calculateTotalUnits({ ...structuredClone(query), dosage: input, durationValue: 4, durationUnit: "d" });
          } catch (caught) { error = caught; }
          expect(error).toMatchObject({ code: "dose-expression-needs-evaluation",
            message: "The prescription contains a calculated dose/rate expression. Provide the evaluated patient-specific dose before calculating medication supply." });
        } else if (expected.kind === "selected-route") {
          expect(member.route).toMatchObject(fixture.r5[0].route);
          for (const style of ["short", "long"] as const) {
            const th = text("th", style);
            expect(th.split(expected.thai)).toHaveLength(2);
            expect(th).toContain("1 เม็ด");
            if (expected.wholeConcept) expect(th).not.toContain("ทางปากด้วยกระบอกที่ให้มา");
          }
          expect(release626347.hasUntranslatedText(input, "th")).toBe(false);
          // The chosen whole route also owns every default exposed to a custom formatter.
          for (const style of ["short", "long"] as const) {
            let calls = 0;
            const callback = (context: any) => {
              calls++;
              const clause = context.clause, clauseBefore = structuredClone(clause);
              const defaultText = context.defaultText, formatDefault = context.formatDefault;
              for (const value of [defaultText, context.formatDefault("short"), context.formatDefault("long")]) {
                expect(value.split(expected.thai)).toHaveLength(2);
                expect(value).toContain("1 เม็ด");
                if (expected.wholeConcept) expect(value).not.toContain("ทางปากด้วยกระบอกที่ให้มา");
              }
              expect(context.formatDefault(style)).toBe(defaultText);
              expect(context.clause).toBe(clause);
              expect(context.clause).toStrictEqual(clauseBefore);
              expect(context.defaultText).toBe(defaultText);
              expect(context.formatDefault).toBe(formatDefault);
              return "Clinic-selected complete route instruction.";
            };
            const options = { locale: "th", realizationMode: "normalized" as const,
              i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
            const optionsBefore = { ...options, i18n: { ...options.i18n } };
            expect(release626347.formatSig(input, style, options)).toBe("Clinic-selected complete route instruction.");
            expect(calls).toBe(1);
            expect(options).toStrictEqual(optionsBefore);
          }
        }
        if (expected.kind !== "expression") {
          const amOnly = fixture.id === "B18-code-only-AM";
          const execution = structuredClone(query);
          if (amOnly) {
            execution.eventClock.MORN = "07:00";
            execution.frequencyDefaults.byFrequency["freq:1/d"] = ["09:00"];
          }
          const time = expected.position === "HS" ? "22:00:00" : amOnly ? "07:00:00" : "08:00:00";
          const due = ["01", "02", "03", "04", "05", "06"].map(day => "2027-01-" + day + "T" + time + "+00:00");
          expect(release626347.nextDueDoses(input, structuredClone(execution))).toStrictEqual(due);
          if (expected.position === "HS") {
            const earlier = { ...structuredClone(query), eventClock: { ...query.eventClock, HS: "21:00" } };
            const explicit = fixture.id === "O02-bedtime-clock";
            const expectedTimes = explicit ? due : due.map(value => value.replace("T22:", "T21:"));
            expect(release626347.nextDueDoses(input, earlier)).toStrictEqual(expectedTimes);
            expect(release626347.calculateTotalUnits({ ...earlier, dosage: input, durationValue: 4, durationUnit: "d" }))
              .toMatchObject({ totalUnits: 4, unit: expected.dose.unit, quantityKind: "scheduled" });
            const detailed = release626347.nextDueDosesDetailed(input, structuredClone(query));
            expect(detailed.map(dose => dose.time)).toStrictEqual(due);
            const origins = fixture.id === "O02-bedtime-clock"
              ? [{ kind: "anchor", code: "HS" }, { kind: "clock", clock: "22:00:00" }]
              : [{ kind: "anchor", code: "HS" }];
            for (const dose of detailed) {
              expect(dose.origins).toHaveLength(origins.length);
              expect(dose.origins).toEqual(expect.arrayContaining(origins));
            }
          }
          expect(release626347.calculateTotalUnits({ ...execution, dosage: input, durationValue: 4, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 4, unit: expected.dose.unit, quantityKind: "scheduled" });
        }
        expect(input).toStrictEqual(before);
        expect(course).toStrictEqual(courseBefore);
      }
      if (stock) {
        if (fixture.provider.mode === "missing") expect(modifierCalls).toHaveLength(0);
        else {
          expect(modifierCalls.some(call => JSON.stringify(call.args) === JSON.stringify(["มือ", ["only"]]))).toBe(true);
          for (const call of modifierCalls) {
            expect(call.arity).toBe(2);
            expect(call.after).toStrictEqual(call.args);
            expect(typeof call.result).toBe("string");
          }
        }
      }
      if (parsed) expect(parsed).toStrictEqual(parsedBefore);
      expect(parseOptions).toStrictEqual(parseOptionsBefore);
    } finally {
      if (stock) {
        release626347.registerInstructionActionLocaleAdapter(stock);
        expect(release626347.getInstructionActionLocaleAdapter("th")).toStrictEqual(stock);
      }
    }
    expect(fixture).toStrictEqual(fixtureBefore);
  });

});


describe("FULL626717 whole selected site wording", () => {
  const fixtures: any[] = [
    {"id":"B03-punctuated-selected-site","finding":"B03","kind":"inline-condition","expectedClinical":"Instill one drop into the left eye daily. Preserve exact selected punctuation/case; add the proven left side once only when absent.","source":"Instill 1 drop into the left eye daily","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left eye","resolution":{"coding":{"system":"http://snomed.info/sct","code":"81745001"},"i18n":{"en":"Eye (ocular site)"}}}},"expected":{"siteCoding":"81745001","amount":{"value":1,"unit":"drop"},"englishWholeSite":"left Eye (ocular site)","selectedLabel":"Eye (ocular site)"}},
    {"id":"B03-complete-lateral-label-control","finding":"B03","kind":"inline-condition","expectedClinical":"Instill one drop into the left eye daily. Preserve exact selected punctuation/case; add the proven left side once only when absent.","source":"Instill 1 drop into the left eye daily","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left eye","resolution":{"coding":{"system":"http://snomed.info/sct","code":"81745001"},"i18n":{"en":"left Eye (ocular site)"}}}},"expected":{"siteCoding":"81745001","amount":{"value":1,"unit":"drop"},"englishWholeSite":"left Eye (ocular site)","selectedLabel":"left Eye (ocular site)"}},
    {"id":"B06-selected-partial-site-translation","finding":"B06","kind":"inline-condition","expectedClinical":"Apply to the left knee only. Whole-site FHIR text translations retain Only, Coding identity/display remains distinct, and complete supplied site wording stays whole.","source":"Apply to left knee only","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left knee","resolution":{"text":"left knee","coding":{"system":"http://snomed.info/sct","code":"82169009"},"i18n":{"en":"left knee","th":"เข่าซ้าย"}}}},"expected":{"siteCoding":"82169009","englishWholeSite":"left knee only","thaiWholeSite":"เข่าซ้ายเท่านั้น","selectedI18n":{"en":"left knee","th":"เข่าซ้าย"},"restriction":"only"}},
    {"id":"B06-complete-site-translation-control","finding":"B06","kind":"inline-condition","expectedClinical":"Apply to the left knee only. Whole-site FHIR text translations retain Only, Coding identity/display remains distinct, and complete supplied site wording stays whole.","source":"Apply to left knee only","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left knee","resolution":{"text":"left knee","coding":{"system":"http://snomed.info/sct","code":"82169009"},"i18n":{"en":"left knee only","th":"เข่าซ้ายเท่านั้น"}}}},"expected":{"siteCoding":"82169009","englishWholeSite":"left knee only","thaiWholeSite":"เข่าซ้ายเท่านั้น","selectedI18n":{"en":"left knee only","th":"เข่าซ้ายเท่านั้น"},"restriction":"only"}}
  ];

  it.each(fixtures)("$id", fixture => {
    const original = structuredClone(fixture), options = structuredClone(fixture.options);
    const optionsBefore = structuredClone(options), parsed = parseSig(fixture.source, options);
    const parsedBefore = structuredClone(parsed);
    const forms = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))];
    for (const input of forms) {
      const before = structuredClone(input), course = importCanonicalCourse(input), courseBefore = structuredClone(course);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], site = member.syntax!.site!;
      expect(site.coding?.code).toBe(fixture.expected.siteCoding);
      expect(site.i18n?.en).toBe(fixture.expected.englishWholeSite);
      if (fixture.finding === "B03") expect(member.amounts?.[0].quantity).toMatchObject(fixture.expected.amount);
      else expect(site.i18n?.th).toBe(fixture.expected.thaiWholeSite);
      const projected = projectCanonicalCourse(course);
      const r5Site = projected.fhir[0].site!;
      const r6Site = projected.fhirNext.step[0].component[0].site!.concept!;
      for (const projectedSite of [r5Site, r6Site]) {
        expect(projectedSite.coding).toContainEqual(expect.objectContaining({
          system: "http://snomed.info/sct", code: fixture.expected.siteCoding
        }));
      }
      for (const primitive of [r5Site._text, r6Site._text]) {
        expect(getPrimitiveTranslation(primitive, "en")).toBe(fixture.expected.englishWholeSite);
        if (fixture.finding === "B06") expect(getPrimitiveTranslation(primitive, "th")).toBe(fixture.expected.thaiWholeSite);
      }
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        expect(en.split(fixture.expected.englishWholeSite)).toHaveLength(2);
        if (fixture.finding === "B03") {
          expect(en).toMatch(/(?<![\d.,/])\b1\s+drop\b/iu);
          expect(en).not.toContain("left left");
        } else {
          const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
          expect(th.split(fixture.expected.thaiWholeSite)).toHaveLength(2);
        }
      }
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(parsed).toStrictEqual(parsedBefore);
    expect(options).toStrictEqual(optionsBefore);
    expect(fixture).toStrictEqual(original);
  });
});

describe("FULL6290763737 independent actions and condition fields", () => {
  type Field = release626347.FhirExtension;
  const fresh = <T>(input: unknown): T => JSON.parse(JSON.stringify(input));
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const translation = (label: string) => group("translation", code("locale", "en"), str("text", label));
  const call = (...args: Field[]) => group("action", code("force", "instruction"),
    str("predicateLemma", "call"), str("predicateDisplay", "Call"), str("semanticClass", "communication"),
    { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
    str("sourceText", "Call the clinic"),
    group("argument", code("role", "object"), str("text", "the clinic")), ...args);
  const guard = (...fields: Field[]) => group("graphRelation", code("kind", "if"),
    { url: "toActionIndex", valueInteger: 0 }, ...fields);
  const clock = (label: string, normalized: string, text = label) => [
    code("role", "time"), code("relation", "before"), str("text", text), str("normalized", normalized),
    group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), translation(label)
  ];
  const dose = () => ({ timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });
  function graphViews(fields: Field[], check: (preview: string, graph: release626347.CanonicalInstructionGraph) => void,
      sublingual = false) {
    const extension = [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), ...fields)];
    const row = { ...dose(), extension, ...(sublingual ? { route: { coding: [{
      system: "http://snomed.info/sct", code: "37839007", display: "Sublingual route"
    }] } } : {}) };
    for (const input of [fresh<FhirDosage[]>([row]),
      fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      check(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }), graph);
      expect(input).toStrictEqual(before);
    }
  }

  it("FULL6302684421 I08 keeps a measured reference when its label changes the determiner", () => {
    const source = "15 minutes after the first dose";
    for (const label of ["your first dose", "after your first dose", "15 minutes after your first dose"]) {
      const time = group("argument", code("role", "time"), code("relation", "after"), str("text", source),
        group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), translation(label));
      graphViews([call(time)], preview => {
        expect(preview).toContain("Call the clinic " + (label.startsWith("15") ? label : source));
        expect(preview.match(/15 minutes/gu)).toHaveLength(1);
      });
    }
  });

  it("FULL6302684421 I09 retains the dialysis restriction beyond a qualified Monday clock", () => {
    const source = "15 minutes before 08:00 on Mondays when you have dialysis";
    for (const label of ["08:00 on Mondays", source]) {
      graphViews([call(group("argument", ...clock(label, "08:00", source)))], preview => {
        expect(preview).toContain("Call the clinic " + source);
        expect(preview.match(/15 minutes/gu)).toHaveLength(1);
        expect(preview.match(/08:00/gu)).toHaveLength(1);
      });
    }
  });

  it("FULL6293349824 I09 keeps dialysis days beside the duration-only translation", () => {
    const source = "15 minutes before 08:00 on dialysis days";
    for (const label of ["15 minutes", "08:00", source]) {
      graphViews([call(group("argument", ...clock(label, "08:00", source)))], preview => {
        expect(preview).toContain("Call the clinic " + source);
        expect(preview.match(/15 minutes/gu)).toHaveLength(1);
        expect(preview.match(/08:00/gu)).toHaveLength(1);
      });
    }
  });

  it("I07 retains a measured lead on a complete frequency adverb", () => {
    for (const [normalized, anchor] of [["08:00", "08:00 daily"], ["CM", "breakfast daily"]]) {
      const complete = "15 minutes before " + anchor;
      for (const label of [anchor, complete]) graphViews([call(group("argument", ...clock(label, normalized)))],
        (preview, graph) => {
          expect(graph.actions[0].args[1]).toMatchObject({ normalized, relation: AdviceRelation.Before,
            quantity: { value: 15, unit: "min" }, i18n: { en: label } });
          expect(preview).toContain("Call the clinic " + complete);
          expect(preview.match(/15 minutes before/gu)).toHaveLength(1);
        });
    }
  });

  it("I08 keeps dialysis days when a translated anchor is only the clock", () => {
    const phrase = "15 minutes before 08:00", full = phrase + " on dialysis days";
    for (const [label, source, expected] of [[phrase, full, full], [full, full, full], [phrase, phrase, phrase]]) {
      graphViews([call(), guard(group("condition", code("role", "condition"), str("text", "dizziness"),
        translation("dizziness " + label)), group("conditionTiming", ...clock("08:00", "08:00", source)))],
      (preview, graph) => {
        expect(graph.relations![0].conditionTiming).toMatchObject({ text: source, i18n: { en: "08:00" } });
        expect(preview).toContain("Call the clinic if dizziness " + expected + ".");
        expect(preview.match(/15 minutes before 08:00/gu)).toHaveLength(1);
        expect(preview.split("on dialysis days")).toHaveLength(source === full ? 2 : 1);
      });
    }
  });

  it("I09 distinguishes a neutral prohibition beside a sublingual dose from an explicit oral warning", () => {
    for (const text of ["", "Do not take", "Do not take by mouth"]) {
      const explicit = text === "Do not take by mouth";
      const frame = group("action", code("force", "warning"), code("polarity", "negate"),
        str("predicateLemma", "take"), str("predicateDisplay", "Take"), str("semanticClass", "administration"),
        { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: text.length },
        str("sourceText", text), ...(explicit ? [group("argument", code("role", "object"), str("text", "by mouth"))] : []));
      graphViews([frame], (preview, graph) => {
        expect(graph.actions[0]).toMatchObject({ sourceText: text, polarity: "negate", predicate: { lemma: "take" } });
        expect(preview).toMatch(/sublingual|under (?:the )?tongue/iu);
        expect(preview).toMatch(/do not take/iu);
        expect(/do not take by mouth/iu.test(preview)).toBe(explicit);
      }, true);
    }
  });

  it("I10 renders the common annotated finding without discarding any Coding", () => {
    const coding = (id: string, codeValue = "404640003", display = "Dizziness"): Field => ({
      id, url: "argumentCoding", valueCoding: { system: "http://snomed.info/sct", code: codeValue, display }
    });
    for (const [entries, agreed] of [
      [[coding("first"), coding("second")], true], [[coding("first")], true],
      [[coding("first"), coding("other", "422587007", "Nausea")], false],
      [[coding("first"), coding("other", "404640003", "Dizziness on standing")], false]
    ] as const) {
      graphViews([call(), guard(group("condition", code("role", "condition"), ...entries))], (preview, graph) => {
        const leaf = graph.relations![0].condition!;
        if ("operator" in leaf) throw new Error("Expected a single finding");
        expect(leaf.codings).toMatchObject(entries.map(entry => entry.valueCoding!));
        expect(leaf.sourceExtensions?.filter(field => field.url === "argumentCoding").map(field => field.id))
          .toEqual(entries.map(entry => entry.id));
        expect(preview).toMatch(/call the clinic/iu);
        expect(preview.match(/\bdizziness\b/giu) ?? []).toHaveLength(agreed ? 1 : 0);
        if (agreed) expect(preview).toMatch(/\bif\b[^.]*dizziness/iu);
      });
    }
  });

  const thaiLabel = (label: string) => group("translation", code("locale", "th"), str("text", label));
  function thaiCallViews(time?: Field, condition?: Field, relation?: Field) {
    const action = group("action", code("force", "instruction"), str("predicateLemma", "call"),
      str("predicateDisplay", "Call"), str("semanticClass", "communication"),
      { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
      str("sourceText", "Call the clinic"),
      group("argument", code("role", "object"), str("text", "the clinic"), thaiLabel("คลินิก")),
      ...(relation ? [relation] : []), ...(time ? [time] : []));
    const row = { ...dose(), extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), action, ...(condition ? [guard(condition)] : []))] };
    return [fresh<FhirDosage[]>([row]), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })];
  }

  it("keeps the dialysis-day restriction when a call time translates just the clock", () => {
    const source = "before 08:00 on dialysis days";
    const complete = "ก่อน08:00 เฉพาะวันที่ฟอกไต";
    const before = code("relation", "before");
    for (const inherited of [false, true]) for (const label of [undefined, "08:00", complete]) {
      const time = group("argument", code("role", "time"), ...(inherited ? [] : [before]),
        str("text", source), str("normalized", "08:00:00"), ...(label ? [thaiLabel(label)] : []));
      for (const input of thaiCallViews(time, undefined, inherited ? before : undefined)) {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain(source);
        expect(th).toContain(label === complete ? complete : "ก่อน08:00 on dialysis days");
        expect(th.split("ก่อน")).toHaveLength(2);
        expect(hasUntranslatedText(input, "th")).toBe(label !== complete);
      }
    }
  });

  it("retains the complete point or event when a supplied time covers only part of the direction", () => {
    for (const [relation, source, complete, short] of [
      ["after", "15 minutes after checking blood pressure", "15 นาทีหลังตรวจความดันโลหิต", "15 นาที"],
      ["before", "15 minutes before 08:00 on dialysis days", "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต", "ก่อน 08:00"]
    ]) for (const label of [short, complete]) {
      const time = group("argument", code("role", "time"), code("relation", relation), str("text", source),
        ...(relation === "before" ? [str("normalized", "08:00")] : []),
        group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), thaiLabel(label));
      for (const input of thaiCallViews(time)) {
        const before = structuredClone(input);
        const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(text.split(label === complete ? complete : source)).toHaveLength(2);
        expect(text.match(/15/g)).toHaveLength(1);
        expect(hasUntranslatedText(input, "th")).toBe(label === short);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("renders a qualified systolic comparison once before punctuation", () => {
    const text = "SBP < 90 mmHg, measured while standing";
    graphViews([call(), guard(str("text", "If " + text), group("condition", code("role", "condition"), str("text", text),
      group("measurement", str("name", "sbp"), code("operation", "lt"), { url: "value", valueDecimal: 90 },
        str("unit", "mmHg"), str("text", "SBP < 90 mmHg"))))], (preview, graph) => {
      expect(graph.relations?.[0].condition).toMatchObject({ measurement: { operation: "lt", value: 90, unit: "mmHg" } });
      expect(preview).toMatch(/(?:^|[.;]\s*)Call the clinic if SBP\s*<\s*90\s*mmHg,\s*measured while standing\b/iu);
      expect(preview).toContain("measured while standing");
      expect(preview.match(/90\s*mmHg/g)).toHaveLength(1);
    });
  });

  it("translates a stock condition display without erasing a more specific name", () => {
    for (const name of ["Itching of skin", "Itching of skin around the dressing"]) {
      const order = importCanonicalCourse(fresh<FhirDosage[]>([dose()]));
      order.stages[0].administrations[0].predicate = { kind: "state", name, expected: true,
        finding: { system: "http://snomed.info/sct", code: "418363000", display: "Itching of skin" } };
      const before = structuredClone(order);
      const text = formatSig(order, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(name === "Itching of skin" ? "คัน" : name);
      expect(order).toStrictEqual(before);
    }
  });

  for (const [id, normalized, anchor, supplied] of [
    ["I11", "08:00", "08:00", thaiLabel("08:00")],
    ["I12", "CM", "breakfast", translation("breakfast")]
  ] as const) {
    it("FULL6294756902 " + id + " retains the dialysis restriction on a measured call before " + anchor, () => {
      const source = "15 minutes before " + anchor + " on dialysis days";
      const before = code("relation", "before");
      for (const inherited of [true, false]) {
        const time = group("argument", code("role", "time"), ...(inherited ? [] : [before]),
          str("text", source), str("normalized", normalized), group("quantity",
            { url: "value", valueDecimal: 15 }, str("unit", "min")), supplied);
        for (const input of thaiCallViews(time, undefined, inherited ? before : undefined)) {
          const original = structuredClone(input);
          const action = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
          expect(action.predicate.lemma).toBe("call");
          const arg = action.args[1];
          expect(arg).toMatchObject({ role: "time", text: source, normalized, quantity: { value: 15, unit: "min" } });
          expect(arg.relation ?? action.relation).toBe(AdviceRelation.Before);
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(th.split(source)).toHaveLength(2);
          expect(th.match(/15/gu)).toHaveLength(1);
          expect(hasUntranslatedText(input, "th")).toBe(true);
          expect(input).toStrictEqual(original);
        }
      }
    });
  }

  it("INC6291747763 I02 audits the dialysis-day restriction retained beside a bare Thai clock", () => {
    const source = "15 minutes before 08:00 on dialysis days";
    const complete = "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต";
    for (const label of [complete, "08:00"]) {
      const time = group("argument", code("role", "time"), code("relation", "before"), str("text", source),
        str("normalized", "08:00"), group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")),
        thaiLabel(label));
      for (const input of thaiCallViews(time)) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject({
          role: "time", relation: AdviceRelation.Before, normalized: "08:00", text: source,
          quantity: { value: 15, unit: "min" }, i18n: { th: label }
        });
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview.split(label === complete ? complete : source)).toHaveLength(2);
        expect(preview.split("08:00")).toHaveLength(2);
        if (label === complete) expect(preview).not.toContain("on dialysis days");
        expect(hasUntranslatedText(input, "th")).toBe(label !== complete);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("INC6291747763 I03 audits the shared standing qualifier and keeps both annotated Codings", () => {
    const display = "Dizziness on standing", translated = "เวียนศีรษะเมื่อยืนขึ้น";
    const entries: Field[] = ["first", "second"].map(id => ({ id, url: "argumentCoding",
      valueCoding: { system: "http://snomed.info/sct", code: "404640003", display } }));
    for (const supplied of [true, false]) {
      const condition = group("condition", code("role", "condition"), ...entries,
        ...(supplied ? [thaiLabel(translated)] : []));
      for (const input of thaiCallViews(undefined, condition)) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const leaf = member.syntax!.instructionGraph!.relations![0].condition!;
        if ("operator" in leaf) throw new Error("Expected a single finding");
        expect(leaf.codings).toMatchObject(entries.map(field => field.valueCoding!));
        expect(leaf.sourceExtensions?.filter(field => field.url === "argumentCoding").map(field => field.id))
          .toEqual(["first", "second"]);
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview.split(supplied ? translated : display)).toHaveLength(2);
        if (supplied) expect(preview).not.toContain(display);
        expect(hasUntranslatedText(input, "th")).toBe(!supplied);
        expect(input).toStrictEqual(before);
      }
    }
  });

  function procedure(source: string, check: (action: AdviceFrame) => void) {
    const parsed = parseSig(source);
    const inputs = [parsed.meta.canonical.course!, fresh<FhirDosage[]>(release626347.toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh<FhirR6DosageInstruction>(parsed.fhirNext)];
    for (const input of inputs) {
      const saved = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const action = member.syntax!.instructionGraph!.actions.find(frame => frame.predicate.lemma === "reinsert")!;
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
      expect(member.schedule?.recurrence?.clocks ?? []).toHaveLength(0);
      check(action);
      expect(input).toStrictEqual(saved);
    }
  }

  it("B03 keeps both governed clocks with the procedure and the original connector", () => {
    for (const label of ["08:00 and 20:00", "08:00 or 20:00", "20:00"]) {
      const source = "Reinsert the ring at " + label;
      procedure(source, action => {
        const times = action.args.filter(arg => arg.role === AdviceArgumentRole.Time);
        expect(times).toHaveLength(1);
        expect(times[0]).toMatchObject({ text: label, relation: AdviceRelation.On });
        if (label === "20:00") expect(times[0].normalized).toBe("20:00:00");
        else {
          expect(source.slice(times[0].span!.start, times[0].span!.end)).toBe(label);
          expect(times[0].normalized ?? "").not.toMatch(/^(?:08|20):00(?::00)?$/u);
        }
      });
    }
  });

  it("B04 retains a terminal For duration separately from the ring and a measured time as one unit", () => {
    const source = "Reinsert the ring for 3 weeks";
    procedure(source, action => {
      const duration = action.args.filter(arg => arg.role === AdviceArgumentRole.Duration);
      expect(duration).toHaveLength(1);
      expect(duration[0]).toMatchObject({ relation: AdviceRelation.For, quantity: { value: 3, unit: "wk" } });
      expect(source.slice(duration[0].span!.start, duration[0].span!.end)).toBe("for 3 weeks");
      expect(action.args.some(arg => arg.role === AdviceArgumentRole.Time)).toBe(false);
    });
    procedure("Reinsert the ring 15 minutes before bedtime", action => {
      expect(action.args.some(arg => arg.role === AdviceArgumentRole.Duration)).toBe(false);
      expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject([
        { relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" } }
      ]);
    });
  });

  const independent = (fields: Field[]): FhirR6DosageInstruction => fresh({ step: [{ component: [{
    ...dose(), condition: [{ text: "Monitoring", extension: [
      group("urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic", group("predicate", ...fields))
    ] }]
  }] }] });
  function compare(left: FhirR6DosageInstruction, right: FhirR6DosageInstruction,
    expected: "equivalent" | "different" | "indeterminate") {
    const before = structuredClone([left, right]);
    for (const input of [left, right])
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeDefined();
    for (const [a, b] of [[left, right], [right, left]]) {
      const comparison = release626347.compareDosages(a, b);
      expect(comparison.differences.some(difference => difference.reason === "input")).toBe(false);
      expect(comparison.status).toBe(expected);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(expected === "equivalent");
    }
    expect([left, right]).toStrictEqual(before);
  }

  it("compares the sided finding even when the condition uses repeated Coding fields", () => {
    const eye = (id: string, url = "argumentCoding", second?: string) => {
      const finding = (value: string): Field => ({ url, valueCoding: { system: "urn:clinic:eye-pain", code: value } });
      return independent([code("kind", "state"), str("name", "eye pain"), str("text", "eye pain"),
        { url: "expected", valueBoolean: true }, group("wording", code("role", "condition"), str("text", "eye pain"),
          finding(id), ...(second ? [finding(second)] : []))]);
    };
    const left = eye("left"), right = eye("right"), saved = structuredClone([left, right]);
    for (const [a, b, side] of [[left, right, "left"], [right, left, "right"]] as const) {
      const member = importCanonicalCourse(a).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({
        kind: "state", name: "eye pain", expected: true,
        wording: { codings: [{ system: "urn:clinic:eye-pain", code: side }] }
      });
      // These are wording Codings without an independently asserted finding.
      const clinical = release626347.compareDosages(a, b);
      expect(clinical.differences.some(difference => difference.reason === "input")).toBe(false);
      expect(clinical.status).toBe("indeterminate");
      expect(release626347.combineMultilingualDosages({ en: a, th: b }).ok).toBe(false);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(false);
      expect(release626347.compareDosages(a, b, { policy: { unknownContent: "exact" } }).status)
        .toBe("different");
    }
    expect([left, right]).toStrictEqual(saved);
    for (const [a, b, equal] of [
      [eye("left"), eye("left", "coding"), true],
      [eye("left"), eye("left", "argumentCoding", "right"), false]
    ] as const) {
      const before = structuredClone([a, b]);
      expect(release626347.combineMultilingualDosages({ en: a, th: b }).ok).toBe(equal);
      expect(release626347.combineMultilingualDosages({ en: b, th: a }).ok).toBe(equal);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(equal);
      expect(release626347.areDosagesEquivalent(b, a)).toBe(equal);
      expect([a, b]).toStrictEqual(before);
    }
  });

  function guardWithCodes(name: string, entries: release626347.FhirCoding[], finding?: release626347.FhirCoding) {
    return independent([code("kind", "state"), str("name", name), str("text", name),
      { url: "expected", valueBoolean: true }, ...(finding ? [{ url: "finding", valueCoding: finding }] : []),
      group("wording", code("role", "condition"), str("text", name),
        ...entries.map(valueCoding => ({ url: "argumentCoding", valueCoding })))]);
  }

  it("FULL6296828592 I01 rejects incompatible sided findings across selection and wording", () => {
    const left = { system: "urn:clinic:eye-pain", code: "left" };
    const explicit = guardWithCodes("eye pain", [], left);
    const matching = guardWithCodes("eye pain", [left]);
    const opposite = guardWithCodes("eye pain", [{ ...left, code: "right" }]);
    expect(importCanonicalCourse(explicit).stages[0].administrations[0].predicate).toMatchObject({ finding: left });
    expect(importCanonicalCourse(opposite).stages[0].administrations[0].predicate).toMatchObject({
      wording: { codings: [{ ...left, code: "right" }] }
    });
    for (const other of [matching, opposite]) {
      for (const [en, th] of [[explicit, other], [other, explicit]]) {
        const before = structuredClone({ en, th });
        expect(release626347.combineMultilingualDosages({ en, th }).ok).toBe(other === matching);
        expect({ en, th }).toStrictEqual(before);
      }
    }
    compare(explicit, opposite, "different");
    compare(explicit, matching, "equivalent");
  });

  it("FULL6296828592 B04 distinguishes a changed cutoff before uncertain terminology", () => {
    function guard(threshold: number, extra: boolean) {
      const label = "low systolic pressure";
      const finding = { system: "urn:clinic:observation", code: "sbp" };
      const qualifier: Field = { url: "argumentCoding", valueCoding: { system: "urn:clinic:local", code: "bp" } };
      return independent([code("kind", "state"), str("name", label), str("text", label),
        { url: "expected", valueBoolean: true }, { url: "finding", valueCoding: finding },
        group("wording", code("role", "condition"), str("text", label), ...(extra ? [qualifier] : []),
          group("measurement", str("name", "sbp"), code("operation", "lt"),
            { url: "value", valueDecimal: threshold }, str("text", label), str("unit", "mmHg")))]);
    }
    const lower = guard(90, false), higher = guard(95, true);
    compare(lower, higher, "different");
    compare(lower, guard(90, true), "indeterminate");
    const policy = { mode: "custom", policy: { unknownContent: "ignore" } } as const;
    const same = guard(90, true);
    for (const [a, b] of [[lower, same], [same, lower]])
      expect(release626347.compareDosages(a, b, policy).status).toBe("equivalent");
    expect(release626347.compareDosages(lower, higher, policy).status).toBe("different");
    for (const [en, th] of [[lower, higher], [higher, lower]]) {
      expect(release626347.combineMultilingualDosages({ en, th }).ok).toBe(false);
    }
  });

  it("FULL6294756902 I01 rejects opposite explicit findings even when each is repeated in its own wording", () => {
    const eye = (side: string) => {
      const finding = { system: "urn:clinic:eye-pain", code: side };
      const input = guardWithCodes("eye pain", [finding], finding);
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toMatchObject({
        name: "eye pain", finding, wording: { codings: [finding] }
      });
      return input;
    };
    const left = eye("left"), right = eye("right");
    compare(left, right, "different");
    compare(left, eye("left"), "equivalent");
    for (const [en, th] of [[left, right], [right, left], [left, eye("left")]]) {
      const before = structuredClone({ en, th });
      expect(release626347.combineMultilingualDosages({ en, th }).ok).toBe(th !== right && en !== right);
      expect({ en, th }).toStrictEqual(before);
    }
  });

  it("FULL6294756902 B07 matches a redundant explicit dizziness finding anywhere in its repeated codings", () => {
    const clinic = { system: "urn:clinic:observations", code: "dizziness" };
    const snomed = { system: "http://snomed.info/sct", code: "404640003" };
    for (const representations of [[clinic, snomed], [snomed, clinic]]) {
      const a = guardWithCodes("dizziness", representations, snomed);
      const b = guardWithCodes("dizziness", representations);
      expect(importCanonicalCourse(a).stages[0].administrations[0].predicate).toMatchObject({
        finding: snomed, wording: { codings: representations }
      });
      compare(a, b, "equivalent");
    }
  });

  it("FULL6294756902 B05 separates the procedure's bedtime anchor and three-week duration", () => {
    const source = "Reinsert the ring before bedtime for 3 weeks";
    procedure(source, action => {
      const times = action.args.filter(arg => arg.role === AdviceArgumentRole.Time);
      const durations = action.args.filter(arg => arg.role === AdviceArgumentRole.Duration);
      expect(times).toMatchObject([{ relation: AdviceRelation.Before, text: "bedtime" }]);
      expect(durations).toMatchObject([{ relation: AdviceRelation.For, quantity: { value: 3, unit: "wk" } }]);
      expect(source.slice(durations[0].span!.start, durations[0].span!.end)).toBe("for 3 weeks");
      expect(times[0].quantity).toBeUndefined();
    });
  });

  it("offers stock Thai conditions after a conditional lead with either vocabulary", () => {
    for (const prnReasons of [undefined, ["ปวดเข่าซ้าย"]]) {
      const options = { locale: "th", limit: 20, prnReasons };
      expect(suggestSig("รับประทาน 1 เม็ด เมื่อมีอ", options))
        .toContain("รับประทาน 1 เม็ด เมื่อมีอาการไมเกรน");
    }
  });

  it("FULL6294756902 B08 suggests nominal reasons after for and keeps a separate conditional clause", () => {
    const options = { locale: "en", limit: 15 };
    const candidates = suggestSig("Use as needed for y", options);
    expect(candidates.some(text => /for you have\b/iu.test(text))).toBe(false);
    expect(suggestSig("Use as needed for vag", options)).toContain("Use as needed for vaginal discharge");
    const prn = parseSig("Use 1 tablet if you have vaginal discharge");
    for (const view of [prn.meta.canonical.course!, fresh<FhirDosage[]>(release626347.toFhirR5Dosages(prn.fhir, prn.course)),
      fresh<FhirR6DosageInstruction>(prn.fhirNext)]) {
      const before = structuredClone(view);
      const member = importCanonicalCourse(view).stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/\b1 tablet\b.*\bas needed for vaginal discharge\b/iu);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("ตกขาว");
      expect(view).toStrictEqual(before);
    }
    const parsed = parseSig("Use 1 tablet only if you have vaginal discharge");
    expect(parsed.meta.canonical.course!.stages[0].administrations[0].predicate)
      .toMatchObject({ kind: "state", expected: true, text: "you have vaginal discharge" });
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/\bif you have vaginal discharge\b/iu);
  });

  it("B05 compares singleton measurement fields by name without certifying a changed cutoff or annotation", () => {
    function measured(reordered: boolean, threshold = 90, annotated = false) {
      const value: Field = { url: "value", valueDecimal: threshold, ...(annotated ? { id: "clinic-reading" } : {}) };
      const unit = str("unit", "mmHg"), label = "low systolic pressure";
      return independent([code("kind", "state"), str("name", label), str("text", label),
        { url: "expected", valueBoolean: true }, group("wording", code("role", "condition"), str("text", label),
          group("measurement", str("name", "sbp"), code("operation", "lt"),
            reordered ? unit : value, str("text", label), reordered ? value : unit))]);
    }
    compare(measured(false), measured(false, 95), "different");
    compare(measured(false), measured(true, 90, true), "indeterminate");
    compare(measured(false), measured(true), "equivalent");
  });

  it("B06 matches a singleton operator independently of the ordered compound operands", async () => {
    const operand = (name: string) => group("conditions", code("kind", "state"), str("name", name),
      str("text", name), { url: "expected", valueBoolean: true });
    const a = operand("dizziness"), b = operand("nausea");
    compare(independent([code("kind", "all"), a, b]), independent([a, b, code("kind", "all")]), "equivalent");
    compare(independent([code("kind", "all"), a, b]), independent([a, b, code("kind", "any")]), "different");
    const { isModeledConditionExtension, parseConditionExtension } = await import("../src/instruction-graph-fhir");
    const leaf = (name: string) => group("condition", code("role", "condition"), str("text", name));
    const all = code("operator", "all"), left = leaf("dizziness"), right = leaf("nausea");
    const reordered = group("condition", left, right, all);
    const original = structuredClone(reordered);
    expect(isModeledConditionExtension(group("condition", all, left, right))).toBe(true);
    expect(isModeledConditionExtension(reordered)).toBe(true);
    expect(parseConditionExtension(reordered)).toMatchObject({ operator: "all",
      operands: [{ text: "dizziness" }, { text: "nausea" }] });
    expect(isModeledConditionExtension(group("condition", left, right, all, all))).toBe(false);
    expect(isModeledConditionExtension(group("condition", left, right, { ...all, id: "annotated" }))).toBe(false);
    expect(reordered).toStrictEqual(original);
  });
});

describe("FULL6294756902 procedure and course ownership", () => {
  function views(source: string) {
    const result = parseSig(source, { locale: "en" });
    const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    return [result.meta.canonical.course!, json(release626347.toFhirR5Dosages(result.fhir, result.course)), json(result.fhirNext!)];
  }

  it("selects the Thai symptom form for the remaining PRN slot", () => {
    const locale = "th";
    const symptomMap = { fever: { text: "fever", i18n: { th: "ไข้" }, conditionI18n: { th: "มีไข้" } } };
    const options = { locale, symptomMap, limit: 1 };
    expect(suggestSig("รับประทาน 1 เม็ด เมื่อมีอาการ", options)).toEqual(["รับประทาน 1 เม็ด เมื่อมีอาการไข้"]);
    expect(suggestSig("รับประทาน 1 เม็ด เมื่อ", options)).toEqual(["รับประทาน 1 เม็ด เมื่อมีไข้"]);
    expect(suggestSig("1 tab po PRN มีอาการไม", { locale, limit: 8 })).toContain("1 tab po PRN มีอาการไมเกรน");
  });

  it("B02 scopes a fronted trigger across each licensed alternative and stops at a sentence", () => {
    const previous = release626347.getMedicationLexerLocalePack("en")!;
    release626347.registerMedicationLexerLocalePack({
      ...previous, apply(tokens, input) {
        return previous.apply(tokens, input).map(token =>
          token.lower === "alternatively" ? { ...token, canonical: "or" } : token);
      }
    });
    try {
      for (const tail of [" or contact the clinic", " alternatively contact the clinic", ". Contact the clinic"]) {
        for (const input of views("If bleeding continues, call your doctor" + tail)) {
          const before = structuredClone(input);
          const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
          expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["call", "contact"]);
          const guards = graph.relations!.filter(edge => edge.kind === AdviceRelation.If);
          expect(guards.map(edge => edge.toActionIndex)).toEqual(tail.startsWith(".") ? [0] : [0, 1]);
          for (const edge of guards) expect(edge.condition).toMatchObject({ text: "bleeding continues" });
          const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          if (tail.startsWith(".")) expect(text).toMatch(/doctor[;] then contact the clinic/iu);
          else expect(text).toMatch(/call your doctor[ ,]+or (?:if bleeding continues,? )?contact the clinic/iu);
          expect(input).toStrictEqual(before);
        }
      }
    } finally { release626347.registerMedicationLexerLocalePack(previous); }
  });

  it("B03 keeps a seven-day course independent of a water or milk choice", () => {
    for (const lead of ["", "for "]) {
      for (const input of views("Take 1 tablet daily " + lead + "7 days with water or with milk")) {
        const before = structuredClone(input);
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(1);
        expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const schedule = members[0].schedule?.recurrence;
        expect(schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", courseLength: { value: 7 } });
        expect(schedule?.courseLength?.code ?? schedule?.courseLength?.unit).toBe("d");
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toMatch(/\b1 tablet\b.*\bonce daily for 7 days\b.*\bwith water or (?:with )?milk\b/iu);
        expect(input).toStrictEqual(before);
      }
    }
    for (const input of views("Take 1 tablet daily 15 minutes before breakfast or before dinner")) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members[0].schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offset: 15 });
      expect(members[1].schedule?.recurrence).toMatchObject({ anchors: ["ACV"] });
      expect(members[1].schedule?.recurrence?.offset).toBeUndefined();
      const [breakfast, dinner] = members.map(member => member.choice);
      expect(breakfast?.groupId).toBeTruthy();
      expect(dinner?.groupId).toEqual(breakfast?.groupId);
      expect(breakfast?.branchId).toBeTruthy();
      expect(dinner?.branchId).toBeTruthy();
      expect(dinner?.branchId).not.toEqual(breakfast?.branchId);
      for (const member of members) expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
    }
  });

  it("FULL6300431421 I16 covers a matching cycle count and retains independent qualifications", () => {
    const source = "Take 1 tablet on days 1-5 of the menstrual cycle for 3 cycles";
    for (const input of views(source)) {
      const before = structuredClone(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].cycleDays)
        .toMatchObject({ days: [1, 2, 3, 4, 5], cycles: 3, reason: "missing-cycle-length" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en).toBe("Take 1 tablet orally; On days 1-5 of the menstrual cycle; Unresolved cycle timing (3 cycles).");
      expect.soft(th).toBe("รับประทานครั้งละ 1 เม็ด; ใช้ในวันที่ 1-5 ของรอบเดือน; ยังระบุเวลาในรอบไม่ได้ (3 รอบ).");
      expect.soft(hasUntranslatedText(input, "th")).toBe(false);
      expect(input).toStrictEqual(before);
    }
    for (const suffix of [" for 4 cycles", " for 3 cycles after confirmation"]) {
      const course = parseSig(source).meta.canonical.course!;
      const retained = "on days 1-5 of the menstrual cycle" + suffix;
      course.stages[0].administrations[0].cycleDays!.sourceText = retained;
      expect(formatSig(course, "long", { locale: "th", realizationMode: "normalized" })).toContain(retained);
      expect(hasUntranslatedText(course, "th")).toBe(true);
    }
  });

  it("FULL6300431421 B11 leaves an explicit singular eye singular", () => {
    for (const input of views("You should close the eye for 1 minute"))
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Should close the eye for 1 minute.");
  });

  it("B04 renders the manner of closing the eyes once alongside the duration", () => {
    for (const gentle of [true, false]) {
      for (const input of views("You should " + (gentle ? "gently " : "") + "close eyes for 1 minute")) {
        const before = structuredClone(input);
        const action = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
        expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Manner).map(arg => arg.text))
          .toEqual(gentle ? ["gently"] : []);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe(gentle ? "Should close the eyes gently for 1 minute." : "Should close the eyes for 1 minute.");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe(gentle ? "ควรหลับตาเบาๆ 1 นาที." : "ควรหลับตา 1 นาที.");
        expect(input).toStrictEqual(before);
      }
    }
  });
});

import { localizedTemporalInstruction as selectedTemporal631 } from "../src/instruction-action-locale-adapter";
import * as clinical631 from "../src";

describe("Selected conditional and temporal provider capabilities", () => {
  const api = clinical631;
  const A = api.AdviceArgumentRole, R = api.AdviceRelation;
  it("realizes a typed OR even when the provider omits the optional join", () => {
    const locale = "qz", stock = api.getInstructionActionLocaleAdapter("en");
    const graph: clinical631.CanonicalInstructionGraph = {
      sourceText: "Contact the clinic", sourceLocale: locale,
      actions: [{ force: api.AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: A.Object, text: "the clinic" }], span: { start: 0, end: 18 }, sourceText: "Contact the clinic" }],
      relations: [{ kind: R.If, toActionIndex: 0, condition: { operator: "any",
        operands: [["404640003", "Dizziness"], ["422587007", "Nausea"]].map(([code, display]) =>
          ({ role: A.Condition, text: "", coding: { system: "http://snomed.info/sct", code, display } })) } }]
    };
    const previous = api.getInstructionActionLocaleAdapter(locale);
    try {
      api.registerInstructionActionLocaleAdapter({ ...stock, locale, joinConditionOperands: undefined });
      expect(api.realizeInstructionGraph(graph, locale)).toBe("Call the clinic if dizziness or nausea");
      api.registerInstructionActionLocaleAdapter({ ...stock, locale, joinConditionOperands: (_, parts) => parts.join(" OR ") });
      expect(api.realizeInstructionGraph(graph, locale)).toBe("Call the clinic if dizziness OR nausea");
    } finally { api.registerInstructionActionLocaleAdapter({ ...previous, locale }); }
  });
  it("delegates a joined governed time label and leaves extra context independent", () => {
    const locale = "qz", previous = api.getInstructionActionLocaleAdapter(locale);
    const coding = { system: "http://snomed.info/sct", code: "21029003", display: "Bedtime" };
    const label = "AtLightsOut";
    try {
      api.registerInstructionActionLocaleAdapter({ ...previous, locale,
        governedTimeLabel: (text, concept) => concept.code === "bedtime" && text === label });
      for (const text of ["Bedtime", "Bedtime after removing contact lenses"]) {
        const result = selectedTemporal631({ coding, text, i18n: { [locale]: label } }, locale);
        expect(result).toEqual(text === "Bedtime" ? { text: label, placement: "inline" } : { text, placement: "independent" });
      }
    } finally { api.registerInstructionActionLocaleAdapter({ ...previous, locale, governedTimeLabel: previous.governedTimeLabel }); }
  });
  it("keeps bilingual R5 advice and the complete custom callback live after a normalized preview", () => {
    const wire = JSON.parse(JSON.stringify(api.parseSig("May cause drowsiness").fhir));
    const before = structuredClone(wire);
    expect(api.formatSig(wire, "long", { locale: "en" })).toBe("May cause drowsiness.");
    expect(api.formatSig(wire, "long", { locale: "th" })).toContain("อาจทำให้ง่วงซึม");
    let calls = 0;
    const custom = api.formatSig(wire, "long", { locale: "en", i18n: { formatLong(context) {
      calls++;
      expect(context.clause.instructionGraph?.actions[0].predicate.lemma).toBe("cause");
      expect(context.defaultText).toBe("May cause drowsiness.");
      expect(context.formatDefault("long")).toBe(context.defaultText);
      return "This medicine may make you sleepy.";
    } } });
    expect(calls).toBe(1);
    expect(custom).toBe("This medicine may make you sleepy.");
    expect(api.formatSig(wire, "long", { locale: "en" })).toBe("May cause drowsiness.");
    expect(wire).toStrictEqual(before);
  });

  it("keeps site recognition live after previewing an immutable R6 course", () => {
    const wire = JSON.parse(JSON.stringify(api.parseSig("Instill 1 drop into both eyes twice daily").fhirNext));
    const before = structuredClone(wire);
    const stock = api.getInstructionActionLocaleAdapter("en");
    const options = { locale: "en", realizationMode: "normalized" } as const;
    const expected = api.formatSig(wire, "long", options);
    expect(expected).toContain("Instill 1 drop twice daily in each eye");
    const calls: string[] = [];
    try {
      api.registerInstructionActionLocaleAdapter({ ...stock, bodySiteObject(...args) {
        calls.push(JSON.stringify(args));
        return stock.bodySiteObject!(...args);
      } });
      expect(api.formatSig(wire, "long", options)).toBe(expected);
      const first = calls.splice(0);
      expect(first.length).toBeGreaterThan(0);
      expect(api.formatSig(wire, "long", options)).toBe(expected);
      expect(calls).toEqual(first);
      const refusal = new Error("site callback");
      api.registerInstructionActionLocaleAdapter({ ...stock, bodySiteObject() { throw refusal; } });
      expect(() => api.formatSig(wire, "long", options)).toThrow(refusal);
      expect(wire).toStrictEqual(before);
    } finally { api.registerInstructionActionLocaleAdapter(stock); }
  });

  it("separates the elapsed Thai ring duration from a numeric clock lead", () => {
    const graph: clinical631.CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "Reinsert the ring",
      actions: [{ force: api.AdviceForce.Sequence, sourceText: "Reinsert the ring", span: { start: 0, end: 17 },
        predicate: { lemma: "reinsert", display: "Reinsert", semanticClass: "manipulate", i18n: { th: "ใส่กลับ" }, realizer: "object-time" },
        args: [{ role: A.Object, text: "the ring", i18n: { th: "วงแหวน" } },
          { role: A.Duration, text: "for 3 weeks", relation: R.For, quantity: { value: 3, unit: "wk" } },
          { role: A.Time, text: "15 minutes before 08:00", normalized: "08:00:00", relation: R.Before,
            quantity: { value: 15, unit: "min" } }] }] };
    expect(api.realizeInstructionGraph(graph, "th")).toContain("วงแหวน 3 สัปดาห์ 15 นาทีก่อน08:00");
  });
});

describe("repeated grouped R5 previews", () => {
  it("retains separate eye schedules and live callback order through interruption and re-entry", () => {
    const source = "1 drop OD q2h x7d then qid; 1 drop OS qid x1mo then bid";
    const wire = JSON.parse(JSON.stringify(clinical631.parseSig(source, { locale: "en" }).fhir));
    const before = structuredClone(wire);
    const en = clinical631.formatSig(wire, "long", { locale: "en" });
    expect(en).toContain("1 drop every 2 hours in the right eye");
    expect(en).toContain("1 drop four times daily for 1 month in the left eye");
    expect(en).toContain("1 drop twice daily in the left eye");
    const sites: string[] = [];
    const stop = new Error("stop on second member");
    let interrupt = true;
    const preview = () => clinical631.formatSig(wire, "long", { locale: "en", i18n: { formatLong(context) {
      const { clause, defaultText } = context;
      expect(clause.dose?.value).toBe(1);
      expect(context.formatDefault("long")).toBe(defaultText);
      sites.push(clause.site!.coding!.code!);
      if (sites.length === 1) {
        const th = clinical631.formatSig(wire, "long", { locale: "th" });
        expect(th).toContain("หยอดตาขวา ครั้งละ 1 หยด ทุก 2 ชั่วโมง");
        expect(th).toContain("หยอดตาซ้าย ครั้งละ 1 หยด วันละ 2 ครั้ง");
      }
      if (interrupt && sites.length === 2) throw stop;
      return "Review " + defaultText;
    } } });
    const right = "1290032005", left = "1290031003";
    expect(preview).toThrow(stop);
    expect(sites.splice(0)).toEqual([right, left]);
    interrupt = false;
    expect(preview().match(/Review Instill/g)).toHaveLength(6);
    expect(sites).toEqual([right, left, right, left, right, left]);
    expect(clinical631.formatSig(wire, "long", { locale: "en" })).toBe(en);
    expect(wire).toStrictEqual(before);
  });
});

describe("Independent dose roles, starting events and authored clinical wording", () => {
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const label = "For the loading dose only";
  const event = { system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" };
  const en = { locale: "en", realizationMode: "normalized" as const };
  const th = { locale: "th", realizationMode: "normalized" as const };
  const wire = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

  it("keeps a pump alarm outside the qualified infusion across component conversions", () => {
    const warning = "Call the clinic if the pump alarms";
    const component = {
      doseAndRate: [{
        type: { text: label, coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" }] },
        doseQuantity: { value: 100, unit: "mL" }, rateQuantity: { value: 25, unit: "mL/h" }
      }],
      additionalInstruction: [{ text: warning }]
    };
    const course = { step: [{ component: [component] }] };
    for (const input of [course, importCanonicalCourse(course), wire(toFhirR5Dosages(course))]) {
      for (const options of [en, th]) {
        const preview = formatSig(input, "long", options);
        expect(preview.split(label)).toHaveLength(2);
        expect(preview.split(warning)).toHaveLength(2);
        expect(preview).toMatch(/For the loading dose only \([^)]*\b100\s*(?:mL|มล\.?|มิลลิลิตร)[^)]*\b25\s*mL\/h\b[^)]*\)[.; ]+Call the clinic if the pump alarms/u);
      }
    }
  });

  it("uses the selected Coding translation on an otherwise unlabelled two-tablet amount", () => {
    const coding = [{ _display: withPrimitiveTranslation(undefined, "en-GB", label) }];
    const row = { doseAndRate: [{ type: { coding }, doseQuantity: { value: 2, unit: "tab" } }] };
    for (const input of [row, [row], importCanonicalCourse(row)]) {
      const preview = formatSig(input, "long", { ...en, locale: "en-GB" });
      expect(preview.split(label)).toHaveLength(2);
      expect(preview).toMatch(/(?<![\d.])2 tablets\b/u);
    }
  });

  it("keeps regional PRN wording and the stock fallback for sibling Thai locales", () => {
    const label = "พะอืดพะอม";
    const coding = [{ system: "http://snomed.info/sct", code: "422587007", display: "Nausea" }];
    const reason = { text: "Nausea", coding, _text: withPrimitiveTranslation(undefined, "th-TH", label) };
    const row = { ...tablet, asNeeded: true, asNeededFor: [reason] };
    for (const input of [row, { step: [{ component: [row] }] }]) {
      const course = importCanonicalCourse(input);
      const reason = course.stages[0].administrations[0].syntax?.prn?.reason;
      expect(localizedValue(reason?.i18n, "th-TH")).toBe(label);
      expect(localizedValue(reason?.i18n, "th-001")).toBe("คลื่นไส้");
      for (const locale of ["th", "th-TH"]) {
        expect(formatSig(course, "long", { ...th, locale })).toContain(label);
      }
      const preview = formatSig(course, "long", { ...th, locale: "th-001" });
      expect(preview).toContain("คลื่นไส้");
      expect(preview).not.toContain(label);
    }
  });

  it("selects complete route wording before an exact stock translation", () => {
    const english = "By mouth using an oral syringe", thai = "ทางปากโดยใช้กระบอกป้อนยา";
    const paired = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", english), "th", thai);
    const coding = [{ system: "http://snomed.info/sct", code: "26643006", display: "Oral",
      _display: withPrimitiveTranslation(paired, "th-TH", "ทางปาก") }];
    const row = { ...tablet, method: { text: "Take" }, route: { coding } };
    for (const input of [row, importCanonicalCourse(row), { step: [{ component: [row] }] }]) {
      const options = { ...th, locale: "th-TH" };
      const text = formatSig(input, "long", options);
      expect(text.split(thai)).toHaveLength(2);
      expect(text).not.toContain(english);
      expect(hasUntranslatedText(input, options.locale)).toBe(false);
    }
  });

  it("merges an explicit zero offset with the same unshifted morning clock", () => {
    const morning = { coding: [{ system: "http://snomed.info/sct", code: "73775008", display: "Morning" }] };
    const row = { ...tablet, method: { text: "Take" }, additionalInstruction: [morning] };
    const repeat = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when: [clinical631.EventTiming.Morning], timeOfDay: ["08:00:00"] };
    const preview = (offset?: number) => formatSig(wire({ ...row, timing: { repeat: { ...repeat, offset } } }), "long", en);
    expect(preview(0)).toBe(preview());
    expect(preview(0)).toMatch(/morning/i);
    expect(preview(0)).toMatch(/8(:00)?( am)?/i);
    expect(preview(30)).not.toBe(preview());
  });

  it("inflects the shared aspect of each signed state independently", () => {
    const aspect = getAdviceLocaleAdapter("en").medicationConditions!.sharedAspectName!;
    expect(aspect("hallucinations", " persists")).toBe("hallucinations persist");
    expect(aspect("agitation", " persist")).toBe("agitation persists");
  });

  it("retains the severity of a supplied regional PRN reason where Thai has only the stock noun", () => {
    const text = "Severe pain";
    const reason = { text: "Pain", _text: withPrimitiveTranslation(undefined, "en-GB", text) };
    const symptom = [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain" }];
    for (const coding of [undefined, symptom]) {
      const row = { ...tablet, asNeeded: true, asNeededFor: [{ ...reason, coding }] };
      for (const input of [row, importCanonicalCourse(row), wire(toFhirR5Dosages([row]))]) {
        const preview = formatSig(input, "long", th);
        expect(preview).toContain("1 เม็ด");
        expect(preview.split(text)).toHaveLength(2);
      }
      const full = { ...reason, coding, _text: withPrimitiveTranslation(reason._text, "th", "ปวดรุนแรง") };
      const preview = formatSig({ ...row, asNeededFor: [full] }, "long", th);
      expect(preview).toContain("ปวดรุนแรง");
      expect(preview).not.toContain(text);
    }
  });

  it("keeps the induction label alongside a known start and does not repeat the standard anchor", () => {
    for (const display of ["Start of induction therapy", "Start of Treatment"]) {
      const start = { contextCode: { coding: [{ ...event, display }] } };
      const input = { step: [{ start, component: [tablet] }] };
      const native = importCanonicalCourse(input);
      expect(native.stages[0].start?.anchor).toBe("treatment-start");
      for (const view of [input, native]) {
        const preview = formatSig(view, "long", en);
        expect(preview).toMatch(/(?<![\d.])1 tablet\b/u);
        expect(preview.split(display)).toHaveLength(display === "Start of Treatment" ? 1 : 2);
      }
    }
  });

  it("keeps an authored IV initialism in the successor instruction", () => {
    const direction = "IV infusion per clinic protocol.";
    const input = { step: [{ component: [tablet] }, { component: [{ text: direction }] }] };
    expect(formatSig(input, "long", en)).toMatch(/Then:? IV infusion per clinic protocol\./u);
  });

  it("keeps an uncovered dialysis event description when its registered reader declines", () => {
    const original = getMedicationLexerLocalePack("en")!;
    const description = "3 h after dialysis";
    const start = { text: description, contextCode: { text: "dialysis" }, offsetDuration: { value: 3, unit: "h" } };
    const input = { step: [{ start, component: [tablet] }] };
    const ordinary = formatSig(input, "long", en);
    expect(ordinary).toContain("3 hours after dialysis");
    expect(ordinary).not.toContain(description);
    try {
      registerMedicationLexerLocalePack({ ...original, relativeEventDescription: () => undefined });
      const preview = formatSig(input, "long", en);
      expect(preview).toContain(description);
      expect(preview).toContain("3 hours after dialysis");
    } finally { registerMedicationLexerLocalePack(original); }
  });
});

describe("Authored timing and oral route evidence", () => {
  const api = clinical631, A = api.AdviceArgumentRole, R = api.AdviceRelation;
  function previews(frame: clinical631.AdviceFrame) {
    const graph: clinical631.CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [frame] };
    const row = { extension: [api.buildInstructionGraphExtension(graph)!] };
    return [[row], { step: [{ component: [row] }] }].map(input =>
      api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" }));
  }

  it("retains the measured delay and food qualification when the label names only the first dose", () => {
    const text = "15 minutes after the first dose with food";
    for (const label of ["the first dose", "first dose", "after the first dose", "15 min after the first dose with food"]) {
      for (const preview of previews({
        force: api.AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: A.Time, relation: R.After, text,
          quantity: { value: 15, unit: "min" }, i18n: { en: label } }]
      })) {
        expect(preview).toContain("Call " + (label.startsWith("15") ? label : text));
        expect(preview.match(/15/g)).toHaveLength(1);
      }
    }
  });

  it("keeps the measured delay on a warning whose only written time is a governed anchor", () => {
    for (const text of ["after the first dose", "15 minutes after the first dose"]) {
      for (const preview of previews({
        force: api.AdviceForce.Instruction, polarity: api.AdvicePolarity.Negate,
        predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: A.Object, text: "the clinic" },
          { role: A.Time, relation: R.After, text, quantity: { value: 15, unit: "min" } }]
      })) {
        expect(preview).toContain("Do not call the clinic 15 minutes after the first dose");
        expect(preview.match(/15/g)).toHaveLength(1);
      }
    }
  });

  it("states the selected cadence once when completing both limits of a prohibition", () => {
    for (const text of ["after 08:00", "twice daily after 08:00", "after 08:00 and before 12:00 twice daily"]) {
      for (const preview of previews({
        force: api.AdviceForce.Instruction, polarity: api.AdvicePolarity.Negate,
        predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" },
        sourceText: "", span: { start: 0, end: 0 },
        args: [{ role: A.Time, text, coding: { code: "BID", system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation" },
          clockAlternatives: [{ relation: R.After, time: "08:00", and: [{ relation: R.Before, time: "12:00" }] }] }]
      })) {
        expect(preview).toMatch(/Do not drive/i);
        expect(preview.match(/twice daily/gi)).toHaveLength(1);
        expect(preview).toMatch(/after 08:00.*before 12:00/i);
        if (text.endsWith("twice daily")) expect(preview).toContain(text);
      }
    }
  });

  it("uses the selected oral technique in each stock language without assigning a route to plain Double", () => {
    for (const sourceText of ["กินเพิ่มเป็นสองเท่า", "รับประทานเพิ่มเป็นสองเท่า", "เพิ่มเป็นสองเท่า", "double"]) {
      const actions = api.parseInstructionActions(sourceText);
      const oral = sourceText === "กินเพิ่มเป็นสองเท่า" || sourceText === "รับประทานเพิ่มเป็นสองเท่า";
      expect(actions).toHaveLength(1);
      expect(actions[0].predicate.lemma).toBe("double");
      expect(actions[0].predicate.semanticComponents?.some(c => c.role === "technique" &&
        c.coding.system === "http://snomed.info/sct" && c.coding.code === "26643006")).toBe(oral);
      const graph = { sourceText, actions };
      expect(api.realizeInstructionGraph(graph, "en")).toBe(oral ? "Double the dose by mouth" : "Double");
      expect(api.realizeInstructionGraph(graph, "th")).toBe(oral ? "รับประทานเพิ่มเป็นสองเท่า" : "เพิ่มเป็นสองเท่า");
    }
  });
});

describe("Complete and incomplete clock wording on imported instructions", () => {
  const api = clinical631;
  type Windows = NonNullable<clinical631.AdviceArgument["clockAlternatives"]>;
  const before: Windows[number] = { relation: api.AdviceRelation.Before, time: "09:00:00" };
  const after: Windows[number] = { relation: api.AdviceRelation.After, time: "07:00:00" };
  const choice = [{ ...before, time: "08:00:00" }, { ...after, time: "17:00:00" }];
  const preview = (input: Parameters<typeof formatSig>[0], locale: string) =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });
  function procedure(text: string, clockAlternatives: Windows, missing = false) {
    const sourceText = "Reinsert the ring";
    const extension = api.buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [{
      force: api.AdviceForce.Sequence, predicate: { lemma: "reinsert", display: "Reinsert" },
      sourceText, span: { start: 0, end: sourceText.length },
      args: [{ role: api.AdviceArgumentRole.Object, text: "the ring" },
        { role: api.AdviceArgumentRole.Time, text, clockAlternatives, sourceExtensions: missing ? [
          { url: "afterClockOption", _valueTime: { extension: [
            { url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }
          ] } }
        ] : undefined }]
    }] })!;
    const r5 = [{ extension: [extension] }];
    return [r5, importCanonicalCourse(r5), api.toDosageDetails(r5)] as const;
  }

  it("retains the complete missed-dose advice over a bare time display", () => {
    const label = "If you miss a dose, resume at the usual time the next day.";
    const coding = [{ system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
      code: "usual-regimen-time", display: "the usual time", _display: withPrimitiveTranslation(undefined, "en", label) }];
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], additionalInstruction: [{ coding }] };
    for (const input of [[row], { step: [{ component: [row] }] }])
      expect(preview(input, "th")).toContain(label);
  });

  it("keeps terminal punctuation on the wire and the usual time inline", () => {
    const display = "the usual time.";
    const coding = [{ system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
      code: "usual-regimen-time", display }];
    const _text = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", "at the usual time"), "th", "เวลาปกติ");
    const component = { timing: { repeat: { frequency: 1, period: 1, periodUnit: api.FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }],
      route: { coding: [{ system: "http://snomed.info/sct", code: "26643006" }] },
      additionalInstruction: [{ coding, _text }] };
    for (const input of [[component], { step: [{ component: [component] }] }]) {
      expect(preview(input, "en")).toBe("Take 1 tablet orally once daily at the usual time.");
      const th = preview(input, "th");
      expect(th.split("เวลาปกติ")).toHaveLength(2);
      expect(th).not.toContain("usual time");
      expect(toFhirR5Dosages(input)[0].additionalInstruction?.[0].coding?.[0].display).toBe(display);
    }
  });

  it.each<[string, Windows]>([
      ["before 09:00", [before]],
      ["after 07:00 and before 09:00", [{ ...after, and: [before] }]],
      ["before 08:00 or after 17:00.", choice],
      ["15 minutes before 08:00 or after 17:00.", [{ ...choice[0], quantity: { value: 15, unit: "min" } }, choice[1]]]
    ])("states each selected clock only once in %s", (label, options) => {
    for (const input of procedure(label, options)) {
      const text = preview(input, "en");
      expect(text).toContain(label);
      const th = preview(input, "th");
      for (const clock of label.match(/\d\d:\d\d/g)!) {
        expect(text.split(clock)).toHaveLength(2);
        expect(th.split(clock)).toHaveLength(2);
      }
    }
  });

  it("keeps distinct limits visible beside a partial or qualified clock label", () => {
    for (const label of ["in the morning", "before 08:00", "before 08:00 or after 17:00 on dialysis days."]) {
      for (const input of procedure(label, choice)) {
        const text = preview(input, "en");
        expect(text).toContain(label);
        expect(text).toMatch(/\(before 0?8:00.* or .*after 17:00/i);
      }
    }
  });

  it("recognizes adjoining Thai clock heads without losing independent qualifiers", () => {
    for (const label of ["ก่อน08:00 หรือ หลัง17:00.", "ก่อน๐๘:๐๐ หรือ หลัง๑๗:๐๐"]) {
      for (const input of procedure(label, choice)) {
        const th = preview(input, "th");
        expect(th).toContain(label);
        expect(th.match(/ก่อน/g)).toHaveLength(1);
        expect(th.match(/หลัง/g)).toHaveLength(1);
      }
    }
    for (const input of procedure("ก่อน08:00 หรือ หลัง17:00 ในวันฟอกไต", choice))
      expect(preview(input, "th")).toMatch(/ในวันฟอกไต.*\(ก่อน08:00.*หรือ.*หลัง17:00/);
  });

  it("shows a missing alternative beside the known clock without dropping its bound", () => {
    for (const label of ["", "before 09:00"]) for (const input of procedure(label, [before], true)) {
      const en = preview(input, "en");
      expect(en.match(/0?9:00/g)).toHaveLength(1);
      expect(en).toMatch(/before 0?9:00.* or .*timing requires review.*after unspecified/i);
      expect(preview(input, "th")).toMatch(/09:00.*หรือ.*ตรวจสอบ.*หลังไม่ระบุค่า/);
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      const time = api.parseInstructionGraphExtension(rows[0].extension)!.actions[0].args[1];
      expect(time.clockAlternatives).toMatchObject([before]);
      expect(time.sourceExtensions).toContainEqual(expect.objectContaining({ url: "afterClockOption",
        _valueTime: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] } }));
    }
  });
});

describe("Procedure clocks without a stated amount", () => {
  const api = clinical631;
  function forms(text: string) {
    const course = api.parseSig(text).meta.canonical.course!;
    const { fhir, fhirNext } = projectCanonicalCourse(course);
    return [course, JSON.parse(JSON.stringify(fhir)), JSON.parse(JSON.stringify(fhirNext))] as const;
  }
  function rounds(first: string, twice = false) {
    const clocks = twice ? [first, "18:00"] : [first];
    return { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
      frequencyDefaults: { byCode: { [twice ? "BID" : "QD"]: clocks }, byFrequency: { [twice ? "freq:2/d" : "freq:1/d"]: clocks } } };
  }

  it.each(["Wash the wound before 08:00 or after 17:00", "ล้างแผลก่อน08:00 หรือ หลัง17:00"])(
    "retains both limits without scheduling either endpoint for %s", text => {
      for (const input of forms(text)) {
        const order = importCanonicalCourse(input).stages[0].administrations[0];
        expect(order.schedule?.recurrence?.clocks).toBeUndefined();
        const graph = order.syntax!.instructionGraph!;
        const owner = graph.actions[graph.primaryOwnership!.administrationActionIndex!];
        expect(owner.args.find(a => a.role === api.AdviceArgumentRole.Time)?.clockAlternatives)
          .toMatchObject([{ relation: "before", time: "08:00:00" }, { relation: "after", time: "17:00:00" }]);
        expect(api.nextDueDoses(input, rounds("07:30"))).toEqual([]);
        for (const locale of ["en", "th"]) {
          const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(preview.split("08:00")).toHaveLength(2);
          expect(preview.split("17:00")).toHaveLength(2);
        }
      }
    });

  it.each([
    ["Wash the wound once daily before 08:00 or after 17:00", false],
    ["Wash the wound once daily, before 08:00 or after 17:00", false],
    ["ล้างแผลวันละครั้งก่อน08:00 หรือ หลัง17:00", false],
    ["ล้างแผลวันละครั้งก่อน08:00หรือหลัง17:00", false],
    ["ล้างแผลวันละครั้งก่อน08:00 น. หรือหลัง17:00 น.", false],
    ["Apply to the wound twice daily before 08:00 or after 17:00", true],
    ["ล้างแผลวันละ 2 ครั้ง ก่อน 08:00 หรือ หลัง 17:00", true]
  ] as const)("restricts the prescribed rounds for %s", (text, twice) => {
    for (const input of forms(text)) {
      const due = api.nextDueDoses(input, rounds("07:30", twice));
      expect(due).toEqual(["2027-01-01T07:30:00+00:00", twice ? "2027-01-01T18:00:00+00:00" : "2027-01-02T07:30:00+00:00"]);
      expect(() => api.nextDueDoses(input, rounds("12:00", twice))).toThrow(/time limits/);
      if (!twice) expect(api.nextDueDoses(input, rounds("17:30"))[0]).toContain("T17:30:00");
      const label = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(label.split("08:00")).toHaveLength(2);
      expect(label.split("17:00")).toHaveLength(2);
      expect(label).toMatch(/ก่อน\s*08:00.*หรือ.*หลัง\s*17:00/);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toMatch(/before 08:00.* or after 17:00/i);
    }
  });

  it("keeps both edges of a window exclusive and explicit appointments exact", () => {
    for (const input of forms("Wash the wound once daily after 07:00 and before 09:00")) {
      expect(api.nextDueDoses(input, rounds("08:00"))[0]).toContain("T08:00:00");
      for (const time of ["07:00", "09:00"])
        expect(() => api.nextDueDoses(input, rounds(time))).toThrow(/time limits/);
    }
    for (const input of forms("Apply to wound at 08:00"))
      expect(api.nextDueDoses(input, rounds("12:00"))[0]).toContain("T08:00:00");
    for (const input of forms("ล้างแผลวันละ 2 ครั้ง เวลา 08:00 และ 17:00"))
      expect(api.nextDueDoses(input, rounds("12:00", true))).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T17:00:00+00:00"]);
  });

  it.each([
    "Take 1 tablet at noon. Call the clinic daily at 07:00.",
    "Call the clinic daily at 07:00. Take 1 tablet at noon.",
    "รับประทาน 1 เม็ดตอนเที่ยง. โทรหาคลินิกทุกวันเวลา 07:00 น."
  ])("keeps the daily call and its clock off the tablet schedule for %s", text => {
    for (const dosage of forms(text)) {
      const order = importCanonicalCourse(dosage).stages[0].administrations[0];
      const call = order.syntax!.instructionGraph!.actions.find(a => a.predicate.lemma === "call")!;
      expect(call.args.filter(a => a.role === api.AdviceArgumentRole.Time))
        .toMatchObject([{ text: text.includes("daily") ? "daily" : "ทุกวัน" }, { normalized: "07:00:00" }]);
      const options = rounds("07:00");
      expect(api.nextDueDoses(dosage, options)).toEqual(["2027-01-01T12:00:00+00:00", "2027-01-02T12:00:00+00:00"]);
      expect(api.calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: api.FhirPeriodUnit.Day }).totalUnits).toBe(2);
      for (const locale of ["en", "th"]) {
        const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        expect(label).toMatch(locale === "en" ? /call (the )?clinic daily at 07:00/i : /โทรติดต่อคลินิกทุกวัน\s*เวลา 07:00/);
        expect(label.split("07:00")).toHaveLength(2);
        expect(hasUntranslatedText(dosage, locale)).toBe(false);
      }
    }
  });

  it.each([
    "Call the clinic daily, before 08:00 take 1 tablet.",
    "Call the clinic, before 08:00 take 1 tablet.",
    "โทรหาคลินิกทุกวัน, ก่อน08:00 รับประทาน 1 เม็ด"
  ])("attaches a fronted limit after the contact instruction in %s", text => {
    for (const dosage of forms(text)) {
      const order = importCanonicalCourse(dosage).stages[0].administrations[0];
      const graph = order.syntax!.instructionGraph!;
      const take = graph.actions.find(a => a.predicate.lemma === "take")!;
      expect(take.args.find(a => a.role === api.AdviceArgumentRole.Time))
        .toMatchObject({ relation: "before", normalized: "08:00:00" });
      expect(order.schedule?.recurrence?.clocks).toBeUndefined();
      expect(api.nextDueDoses(dosage, rounds("07:30"))).toEqual([]);
      for (const locale of ["en", "th"]) {
        const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        expect(label.split("08:00")).toHaveLength(2);
        expect(label).toMatch(locale === "en" ? /call .*take .*before 08:00/i : /โทรติดต่อ.*รับประทาน.*ก่อน\s*08:00/);
      }
    }
  });

  it("retains only the explicit tablet appointment after a daily call", () => {
    for (const dosage of forms("Call the clinic daily, before 08:00 take 1 tablet at 07:00.")) {
      const options = rounds("08:00");
      expect(api.nextDueDoses(dosage, options)).toEqual(["2027-01-01T07:00:00+00:00", "2027-01-02T07:00:00+00:00"]);
      expect(api.calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: api.FhirPeriodUnit.Day }).totalUnits).toBe(2);
    }
  });

  it("keeps a separate wound instruction off the tablet schedule", () => {
    for (const dosage of forms("Take 1 tablet daily. Wash the wound before 08:00")) {
      const options = rounds("12:00");
      expect(api.nextDueDoses(dosage, options)).toEqual(["2027-01-01T12:00:00+00:00", "2027-01-02T12:00:00+00:00"]);
      expect(api.calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: api.FhirPeriodUnit.Day }).totalUnits).toBe(2);
    }
  });
});

describe("Relative clocks of a later procedure with its own cadence", () => {
  const api = clinical631;
  it.each([
    ["Take 1 tablet at noon. Wash the wound once daily ", "before 08:00 or after 17:00"],
    ["Take 1 tablet at noon. Wash the wound twice daily, ", "before 08:00 or after 17:00"],
    ["รับประทาน 1 เม็ด เวลา 12:00 น. ล้างแผลวันละครั้ง", "ก่อน08:00หรือหลัง17:00"]
  ])("binds both limits to the later action in %s%s", (lead, clocks) => {
    const source = lead + clocks;
    const actions = api.parseInstructionActions(source);
    expect(actions.map(a => a.predicate.lemma)).toEqual(["take", "wash"]);
    expect(actions[0].args.some(a => a.clockAlternatives)).toBe(false);
    const time = actions[1].args.find(a => a.role === api.AdviceArgumentRole.Time);
    expect(time).toMatchObject({ text: clocks, span: { start: lead.length, end: source.length },
      clockAlternatives: [{ relation: "before", time: "08:00:00" }, { relation: "after", time: "17:00:00" }] });
  });

  it("keeps a fronted bound on the first action and a different limit on the next", () => {
    const actions = api.parseInstructionActions("Before 08:00, take 1 tablet. Wash the wound once daily after 17:00.");
    expect(actions.map(a => a.args.find(arg => arg.role === api.AdviceArgumentRole.Time)))
      .toMatchObject([{ relation: "before", normalized: "08:00:00" }, { relation: "after", normalized: "17:00:00" }]);
  });
});

describe("Clock limits separated from the dose by its route", () => {
  const api = clinical631;
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  function forms(text: string) {
    const parsed = parseSig(text);
    const course = parsed.meta.canonical.course!;
    const projected = projectCanonicalCourse(course);
    return [course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext)),
      JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))] as const;
  }

  it.each([
    ["Inject 1 mL subcutaneously before 08:00 or 2 mL after 17:00.", "34206005"],
    ["Take 1 tablet by mouth before 08:00 or inject 2 mL subcutaneously after 17:00.", "26643006"]
  ])("keeps each bound with its own route and amount in %s", (text, firstRoute) => {
    for (const dosage of forms(text)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows.map(row => row.route?.coding?.[0].code)).toEqual([firstRoute, "34206005"]);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(rows.map(row => row.syntax!.instructionGraph!.actions[0].args.find(arg => arg.role === api.AdviceArgumentRole.Time)))
        .toMatchObject([{ relation: "before", normalized: "08:00:00" }, { relation: "after", normalized: "17:00:00" }]);
      for (const row of rows) {
        const { groupId, branchId } = row.choice!;
        const options = { ...query, alternativeChoices: { [groupId]: branchId } };
        expect(row.schedule?.recurrence?.clocks).toBeUndefined();
        expect(api.nextDueDoses(dosage, options)).toEqual([]);
        expect(() => api.calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: api.FhirPeriodUnit.Day }))
          .toThrow(/no executable frequency or dosing time/);
      }
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/before 08:00.* or .*after 17:00.*subcutaneously/);
      expect(en).not.toMatch(/by mouth.*orally/);
      expect(th).toMatch(/ก่อน\s*08:00.*หรือ.*หลัง\s*17:00.*เข้าใต้ผิวหนัง/);
      expect(th.split("17:00")).toHaveLength(2);
    }
  });

  it.each(["Inject 1 mL SC daily before 08:00.", "ฉีด 1 มล. เข้าใต้ผิวหนัง วันละครั้ง ก่อน 08:00"])(
    "checks the daily position against the bound in %s", text => {
      for (const dosage of forms(text)) {
        const options = (time: string) => ({ ...query, frequencyDefaults: {
          byCode: { QD: [time] }, byFrequency: { "freq:1/d": [time] }
        } });
        expect(hasUntranslatedText(dosage, /[ก-ฮ]/u.test(text) ? "en" : "th")).toBe(false);
        expect(api.nextDueDoses(dosage, options("07:30"))[0]).toContain("T07:30:00");
        expect(() => api.nextDueDoses(dosage, options("08:00"))).toThrow(/time limits/);
        expect(api.calculateTotalUnits({ dosage, ...options("07:30"), durationValue: 2, durationUnit: api.FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "mL" });
      }
    });
});

describe("qualification of symptoms sharing a coding", () => {
  const coding = { system: "http://snomed.info/sct", code: "418363000", display: "Itching of skin" };
  const th = { locale: "th", realizationMode: "normalized" as const };
  const severe = "Severe wound itching";

  it.each(["คันแผล", "คันแผลรุนแรง"])("checks the complete reason against %s", label => {
    const _text = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", severe), "th", label);
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true,
      asNeededFor: [{ text: "Wound itching", _text, coding: [coding] }] };
    for (const input of [row, importCanonicalCourse(row), { step: [{ component: [row] }] }]) {
      const missing = label === "คันแผล";
      const preview = formatSig(input, "long", th);
      expect(preview).toContain(missing ? severe : label);
      expect(hasUntranslatedText(input, "th")).toBe(missing);
    }
  });

  it("keeps registered wound wording distinct from the generic coding display", () => {
    const label = "คันรุนแรงบริเวณแผลผ่าตัด";
    const symptomMap = { "incision itching": { text: "Incision itching", coding,
      i18n: { en: "Severe incision itching", th: label } } };
    const result = parseSig("Take 1 tablet as needed for incision itching", { symptomMap });
    expect(formatSig(result.meta.canonical.course!, "long", th)).toContain(label);
  });
});


// Moved O01 safety cases retain their original full titles and assertion runner.
import * as Release627484 from "../src";
type Release627484Fixture = {
  id: string; finding: string; kind: string;
  r6?: Release627484.FhirR6DosageInstruction; r5?: Release627484.FhirDosage;
  condition?: Parameters<typeof Release627484.setDosageCondition>[1];
  options: Release627484.FormatOptions; callbackDefaults?: boolean;
  expected: { contains: string[]; absent?: string[]; once?: string[]; quantities?: number[];
    roleWording?: string[]; ordinaryQuery?: boolean; noAmounts?: boolean; audit?: boolean };
};
const release627484Clinical: Release627484Fixture[] = [
  {
    "id": "O01-header-companion-safety",
    "finding": "O01",
    "kind": "safety",
    "r6": {
      "renderedInstruction": "Use the blue bottle",
      "_renderedInstruction": {
        "id": "header-translation",
        "extension": [
          {
            "url": "http://hl7.org/fhir/StructureDefinition/translation",
            "extension": [
              {
                "url": "lang",
                "valueCode": "th"
              },
              {
                "url": "content",
                "valueString": "ใช้ขวดสีฟ้า"
              }
            ]
          }
        ]
      },
      "safety": {
        "id": "course-safety",
        "_ifExceeded": {
          "id": "safety-translation",
          "extension": [
            {
              "url": "http://hl7.org/fhir/StructureDefinition/translation",
              "extension": [
                {
                  "url": "lang",
                  "valueCode": "th"
                },
                {
                  "url": "content",
                  "valueString": "หากเกินขนาดให้ติดต่อคลินิก"
                }
              ]
            }
          ]
        },
        "extension": [
          {
            "url": "urn:clinic:safety-owner",
            "valueString": "keep"
          }
        ]
      }
    },
    "options": {
      "locale": "th",
      "realizationMode": "roundtrip"
    },
    "expected": {
      "contains": [
        "ใช้ขวดสีฟ้า",
        "หากเกินขนาดให้ติดต่อคลินิก"
      ],
      "once": [
        "หากเกินขนาดให้ติดต่อคลินิก"
      ],
      "noAmounts": true
    }
  },
  {
    "id": "O01-regional-safety-override",
    "finding": "O01",
    "kind": "safety",
    "r6": {
      "renderedInstruction": "Use the blue bottle",
      "_renderedInstruction": {
        "id": "header-translation",
        "extension": [
          {
            "url": "http://hl7.org/fhir/StructureDefinition/translation",
            "extension": [
              {
                "url": "lang",
                "valueCode": "th"
              },
              {
                "url": "content",
                "valueString": "ใช้ขวดสีฟ้า"
              }
            ]
          }
        ]
      },
      "safety": {
        "_ifExceeded": {
          "extension": [
            {
              "url": "http://hl7.org/fhir/StructureDefinition/translation",
              "extension": [
                {
                  "url": "lang",
                  "valueCode": "en-GB"
                },
                {
                  "url": "content",
                  "valueString": "Contact the clinic if the limit is exceeded."
                }
              ]
            }
          ]
        }
      }
    },
    "options": {
      "locale": "en-US",
      "i18n": {
        "locale": "en-GB"
      },
      "realizationMode": "roundtrip"
    },
    "expected": {
      "contains": [
        "Use the blue bottle",
        "Contact the clinic if the limit is exceeded"
      ],
      "once": [
        "Contact the clinic if the limit is exceeded"
      ],
      "noAmounts": true
    }
  },
  {
    "id": "O01-unmatched-safety-translation-control",
    "finding": "O01",
    "kind": "safety",
    "r6": {
      "renderedInstruction": "Use the blue bottle",
      "_renderedInstruction": {
        "id": "header-translation",
        "extension": [
          {
            "url": "http://hl7.org/fhir/StructureDefinition/translation",
            "extension": [
              {
                "url": "lang",
                "valueCode": "th"
              },
              {
                "url": "content",
                "valueString": "ใช้ขวดสีฟ้า"
              }
            ]
          }
        ]
      },
      "safety": {
        "_ifExceeded": {
          "extension": [
            {
              "url": "http://hl7.org/fhir/StructureDefinition/translation",
              "extension": [
                {
                  "url": "lang",
                  "valueCode": "ja"
                },
                {
                  "url": "content",
                  "valueString": "上限を超えたら連絡"
                }
              ]
            }
          ]
        }
      }
    },
    "options": {
      "locale": "th",
      "realizationMode": "roundtrip"
    },
    "expected": {
      "contains": [
        "ใช้ขวดสีฟ้า",
        "上限を超えたら連絡"
      ],
      "noAmounts": true,
      "once": [
        "上限を超えたら連絡"
      ]
    }
  },
  {
    "id": "O01-empty-safety-companion-control",
    "finding": "O01",
    "kind": "safety",
    "r6": {
      "renderedInstruction": "Use the blue bottle",
      "_renderedInstruction": {
        "id": "header-translation",
        "extension": [
          {
            "url": "http://hl7.org/fhir/StructureDefinition/translation",
            "extension": [
              {
                "url": "lang",
                "valueCode": "th"
              },
              {
                "url": "content",
                "valueString": "ใช้ขวดสีฟ้า"
              }
            ]
          }
        ]
      },
      "safety": {
        "_ifExceeded": {
          "extension": [
            {
              "url": "http://hl7.org/fhir/StructureDefinition/translation",
              "extension": [
                {
                  "url": "lang",
                  "valueCode": "th"
                },
                {
                  "url": "content",
                  "valueString": ""
                }
              ]
            }
          ]
        }
      }
    },
    "options": {
      "locale": "th",
      "realizationMode": "roundtrip"
    },
    "expected": {
      "contains": [
        "ใช้ขวดสีฟ้า"
      ],
      "noAmounts": true
    }
  }
];
const release627484Query = {"orderedAt":"2027-01-01T00:00:00Z","from":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":2} as const;
function release627484Views(fixture: Release627484Fixture) {
  if (fixture.r6) {
    const source = structuredClone(fixture.r6);
    const values = [
      { form: "native", input: Release627484.importCanonicalCourse(source) },
      { form: "R5", input: structuredClone(Release627484.toFhirR5Dosages(source)) },
      { form: "R6", input: structuredClone(source) }
    ];
    return values;
  }
  const row = structuredClone(fixture.r5!);
  if (fixture.condition) Release627484.setDosageCondition(row, fixture.condition);
  const course = Release627484.importCanonicalCourse([row]);
  const projected = Release627484.projectCanonicalCourse(course);
  return [
    { form: "native", input: course },
    { form: "R5", input: structuredClone(projected.fhir) },
    { form: "R6", input: structuredClone(projected.fhirNext) }
  ];
}
describe("FULL6274849664 Release selected role safety boundary and locale", () => {
  for (const fixture of release627484Clinical) it(fixture.id, () => {
    for (const { input } of release627484Views(fixture)) {
      const options = fixture.options;
      const course = Release627484.importCanonicalCourse(input);
      const texts = {
        short: Release627484.formatSig(input, "short", options),
        long: Release627484.formatSig(input, "long", options)
      };
      // The compact dose/clock preview does not render additional instructions.
      if (fixture.kind === "temporal-label") {
        expect(texts.short).toMatch(/(?:^|\s)1\s*เม็ด(?=\s|$)/u);
        expect(texts.short).toContain("08:00");
      }
      for (const text of fixture.kind === "temporal-label" ? [texts.long] : [texts.short, texts.long]) {
        if (fixture.id === "B08-whole-translation")
          expect(text).not.toContain("หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป");
        for (const part of fixture.expected.contains) expect(text).toContain(part);
        for (const part of fixture.expected.absent ?? []) expect(text).not.toContain(part);
        for (const part of fixture.expected.once ?? []) expect(text.split(part).length - 1).toBe(1);
        if (fixture.id === "B07-later-translation-source-order" || fixture.id === "B07-later-translation-reversed") {
          expect(text).toMatch(/(?:หลังการถอดสายสวน\s*(?<![\d.,−-])2\s*ชั่วโมง|(?<![\d.,−-])2\s*ชั่วโมง\s*หลังการถอดสายสวน)/u);
          expect(text).not.toMatch(/[-−]\s*2\s*ชั่วโมง/u);
          expect(text).toMatch(/(?<![\d.,-])1\s*เม็ด\s+วันละครั้ง\s+(?:เวลา\s+)?08:00(?!\d)/u);
          expect(text.match(/เม็ด/gu)).toHaveLength(1);
          expect(text.match(/\b\d{1,2}:\d{2}\b/gu)).toEqual(["08:00"]);
        }
        if (fixture.kind === "role" && fixture.expected.quantities?.length === 1) {
          // A primary dose owns its adjacent qualifier. A labelled dose carries the role in its label.
          expect(text.match(/เม็ด/gu)).toHaveLength(1);
          if (fixture.id === "I02-no-applicable-role-translation-control") {
            expect(text).toMatch(/^(?:รับประทานครั้งละ\s*)?2\s*เม็ด\s+วันละครั้ง\s+(?:เวลา\s+)?08:00\.?$/u);
          } else expect(text).toMatch(fixture.id === "I02-calculated-role-control"
            ? /(?:^|;\s*)ขนาดยา\s*\(ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\):\s*(?:ครั้งละ\s*)?2\s*เม็ด\.?$/u
            : /^(?:รับประทานครั้งละ\s*)?2\s*เม็ด\s+วันละครั้ง\s+(?:เวลา\s+)?08:00;\s*ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\.?$/u);
        }
        if (fixture.id === "I02-multiple-labelled-amounts-control") {
          const doses = text.split(";").filter(part => part.includes("เม็ด")).map(part => part.trim());
          expect(doses).toHaveLength(2);
          expect(doses).toEqual(expect.arrayContaining([
            expect.stringMatching(/^ขนาดยา\s*\(ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\):\s*(?:ครั้งละ\s*)?2\s*เม็ด$/u),
            expect.stringMatching(/^ขนาดยา\s*\(ขนาดยาต่อเนื่อง\):\s*(?:ครั้งละ\s*)?1\s*เม็ด$/u)
          ]));
        }
      }
      const projected = Release627484.projectCanonicalCourse(course);
      if (fixture.kind === "role") {
        const amounts = course.stages[0].administrations[0].amounts!;
        expect(amounts.map(amount => amount.quantity?.value)).toStrictEqual(fixture.expected.quantities);
        expect(amounts.map(amount => amount.role)).toStrictEqual(
          fixture.r6!.step![0].component[0].doseAndRate!.map(amount => amount.type));
        expect(projected.fhirNext.step![0].component[0].doseAndRate!.map(amount => amount.type))
          .toStrictEqual(fixture.r6!.step![0].component[0].doseAndRate!.map(amount => amount.type));
      } else if (fixture.kind === "safety") {
        expect(projected.fhirNext.safety).toStrictEqual(fixture.r6!.safety);
        expect(Object.prototype.hasOwnProperty.call(projected.fhirNext.safety!, "ifExceeded"))
          .toBe(Object.prototype.hasOwnProperty.call(fixture.r6!.safety!, "ifExceeded"));
        expect(projected.fhirNext.safety!._ifExceeded).toStrictEqual(fixture.r6!.safety!._ifExceeded);
        for (const stage of course.stages) for (const member of stage.administrations)
          expect(member.amounts?.length ?? 0).toBe(0);
      } else if (fixture.kind === "boundary") {
        expect(projected.fhirNext.step![0].start).toStrictEqual(fixture.r6!.step![0].start);
        expect(() => Release627484.nextDueDoses(input, release627484Query)).toThrow();
      } else if (fixture.kind === "temporal-label") {
        expect(projected.fhirNext.step![0].component[0].additionalInstruction)
          .toStrictEqual(fixture.r6!.step![0].component[0].additionalInstruction);
        if (fixture.id === "B08-different-qualifier")
          expect(Release627484.hasUntranslatedText(input, "th")).toBe(true);
        if (fixture.id === "B08-whole-translation")
          expect(Release627484.hasUntranslatedText(input, "th")).toBe(false);
      } else if (fixture.kind === "condition-locale") {
        if (fixture.id === "B09-independent-advice") {
          expect(texts.long).toContain("clinic-selected light-headedness");
          expect(texts.long).toMatch(/use the blue bottle/iu);
        }
        expect(Release627484.getDosageCondition(projected.fhir[0])).toMatchObject(fixture.condition!);
        expect(Release627484.nextDueDoses(input, {
          ...release627484Query, evaluateCondition: () => false
        })).toStrictEqual([]);
      }
      if (fixture.expected.audit !== undefined)
        expect(Release627484.hasUntranslatedText(input, options.i18n?.locale ?? options.locale ?? "en"))
          .toBe(fixture.expected.audit);
      if (fixture.expected.ordinaryQuery) {
        expect(Release627484.nextDueDoses(input, release627484Query)).toStrictEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(Release627484.nextDueDosesDetailed(input, release627484Query).map(value => value.time))
          .toStrictEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        const amount = fixture.expected.quantities?.[0] ?? 1;
        expect(Release627484.calculateTotalUnits({
          dosage: input, ...release627484Query, durationValue: 2, durationUnit: Release627484.FhirPeriodUnit.Day
        }).totalUnits).toBe(2 * amount);
      }
      if (fixture.callbackDefaults) for (const style of ["short", "long"] as const)
        for (const returned of ["", "Clinic-selected complete instruction."]) {
          let calls = 0;
          const callback = function(this: unknown, context:
            Parameters<NonNullable<NonNullable<Release627484.FormatOptions["i18n"]>["formatLong"]>>[0] |
            Parameters<NonNullable<NonNullable<Release627484.FormatOptions["i18n"]>["formatShort"]>>[0]) {
              calls++;
              expect(arguments.length).toBe(1);
              expect(this).toEqual(expect.objectContaining({
                [style === "short" ? "formatShort" : "formatLong"]: callback
              }));
              expect(context.style).toBe(style);
              expect(context.realizationMode).toBe(options.realizationMode);
              expect(context.defaultText).toBe(texts[style]);
              const clause = context.clause;
              for (const target of ["short", "long", "short", "long"] as const)
                expect(context.formatDefault(target)).toBe(texts[target]);
              expect(context.clause).toBe(clause);
              return returned;
            };
          const custom: Release627484.FormatOptions = {
            ...options, i18n: { ...options.i18n, ...(style === "short" ? { formatShort: callback } : { formatLong: callback }) }
          };
          expect(Release627484.formatSig(input, style, custom)).toBe(returned);
          expect(calls).toBe(1);
        }
    }
  });
});

describe("Independent course safety responses in roundtrip", () => {
  const english = "Contact the clinic if the limit is exceeded";
  const japanese = "上限を超えたら連絡";
  const thai = "หากเกินขนาดให้ติดต่อคลินิก";
  const header = "Use the blue bottle", translatedHeader = "ใช้ขวดสีฟ้า";
  const translations = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);

  it.each(["en", "ja", "th", "empty"])("preserves an independent response with and without a header (%s)", language => {
    const response = language === "en" ? english : language === "ja" ? japanese : language === "th" ? thai : "";
    for (const withHeader of [false, true]) {
      const safety = { id: "independent-safety",
        _ifExceeded: language === "empty" ? { id: "response-metadata" } : translations(language, response),
        extension: [{ url: "urn:clinic:external-safety-policy", valueString: "retain independent response" }] };
      const wire = { ...(withHeader ? { renderedInstruction: header,
        _renderedInstruction: withPrimitiveTranslation(translations("en", header), "th", translatedHeader) } : {}), safety };
      const course = importCanonicalCourse(structuredClone(wire));
      const projected = projectCanonicalCourse(course);
      expect(projected.fhirNext.safety).toEqual(safety);
      expect(projected.fhirNext.renderedInstruction).toBe(wire.renderedInstruction);
      expect(projected.fhirNext._renderedInstruction).toEqual(wire._renderedInstruction);
      const inputs = [structuredClone(wire), course,
        structuredClone(toFhirR5Dosages(wire)), structuredClone(projected.fhirNext)];
      for (const input of inputs) {
        const native = importCanonicalCourse(input);
        expect(native.stages.every(stage => stage.administrations.length === 0)).toBe(true);
        expect(native.safety?.limits?.length ?? 0).toBe(0);
        for (const locale of ["en", "th"]) {
          expect(hasUntranslatedText(input, locale)).toBe(Boolean(response) && language !== locale);
          for (const style of ["short", "long"] as const) {
            for (const realizationMode of [undefined, "normalized", "roundtrip"] as const) {
              const text = formatSig(input, style, { locale, ...(realizationMode ? { realizationMode } : {}) });
              if (response) expect(text.split(response), JSON.stringify({ language, withHeader, locale, realizationMode, text })).toHaveLength(2);
              else expect(text).toBe(withHeader ? locale === "th" ? translatedHeader : header : "");
              if (withHeader) {
                expect(text.split(locale === "th" ? translatedHeader : header)).toHaveLength(2);
                expect(text).not.toContain(locale === "th" ? header : translatedHeader);
              }
              expect(text).not.toMatch(/undefined|NaN/u);
            }
            if (response) expect(formatSig(input, style).split(response)).toHaveLength(2);
          }
        }
      }
    }
  });

  it("selects an available response translation in every mode without dropping its source record", () => {
    const _ifExceeded = withPrimitiveTranslation(translations("en", english), "th", thai);
    const wire = { renderedInstruction: header, _renderedInstruction: withPrimitiveTranslation(translations("en", header), "th", translatedHeader),
      safety: { id: "translated-safety", _ifExceeded } };
    const course = importCanonicalCourse(wire), projected = projectCanonicalCourse(course);
    expect(projected.fhirNext.safety).toEqual(wire.safety);
    for (const input of [wire, course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      for (const locale of ["en", "th"]) {
        expect(hasUntranslatedText(input, locale)).toBe(false);
        for (const style of ["short", "long"] as const)
          for (const realizationMode of [undefined, "normalized", "roundtrip"] as const) {
            const text = formatSig(input, style, { locale, ...(realizationMode ? { realizationMode } : {}) });
            expect(text.split(locale === "th" ? thai : english)).toHaveLength(2);
            expect(text).not.toContain(locale === "th" ? english : thai);
          }
      }
    }
  });
});
