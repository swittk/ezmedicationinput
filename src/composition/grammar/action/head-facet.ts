import {FhirPeriodUnit as PU} from "../../../types";
import {methodRouteSense} from "./route-sense";
import {normalizeActionSurface} from "../../../instruction-action-terminology";
import {methodMannerClass} from "../manner/valence";
import {materialRights} from "../material/rights";
import {SYMPTOM_ADJUSTMENT_PATIENT_INSTRUCTION_LEADS,CLINICAL_RATE_ADMINISTRATION_HEADS} from "../../../hpsg/lexical-classes";
import {licensesAdministrationDuration} from "../../../instruction-action-terminology";
import {siteSelectionRole} from "../anatomy/recipient";
import {productLicenseForOriginalHead} from "../preparation/valence";
import {quantityLicense} from "./quantity";
import type {LexicalHead} from "./terms";
import type {HeadFacet,HeadUse} from "./certified-ports";
import {affirmativeProcedure,procedureWithoutSelectedDose} from "../../../hpsg/action-binding";
import {isMedicationWithholdingHeadCandidate,definitionCanRepresentPrimaryAdministration} from "../../../instruction-action-terminology";
export function witnessedHead(h:LexicalHead):HeadFacet {
  const d=h.definition,finite=h.directive.activityForm!=="nonfinite" && h.directive.frame===h.frame &&
    !h.frame.polarity && !h.frame.modality && !h.directive.dependent;
  // A bare Activity alias must not be an unfinished incorporated governor
  // (e.g. the equivalent of "rinsing with"). A full such verbal clause can
  // still retain its own separately selected material.
  const originalMaterial=materialRights(d,h.source.text);
  const verbalActivity=!h.requiredConcepts?.length&&originalMaterial!=="incorporated"&&
    (d.activityAliases?.indexOf(normalizeActionSurface(h.source.text))??-1)>=0;
  const quantity=quantityLicense(d),dependent=verbalActivity && h.directive.activityForm==="nonfinite" && quantity==="medication" &&
    definitionCanRepresentPrimaryAdministration(d) && isMedicationWithholdingHeadCandidate(d,true);
  const use:HeadUse=finite?(quantity==="repeat-object"?"none":quantity):dependent?"dependent-medication":"nonfinite";
  const care=finite && affirmativeProcedure(h.frame,d) && !h.directive.explicit && !h.directive.complementRelation && use!=="withholding" && d.semanticClass!=="repeat";
  const product=productLicenseForOriginalHead(h),licensedUse=use!=="medication" || definitionCanRepresentPrimaryAdministration(d) && !h.requiredConcepts?.length ? use:"none";
  // A lexical Object right is not a claim that an unknown word is a drug.
  // Intrinsic avoidance has its own warning force; a selected-dose hold or
  // recipient-specific communication cannot borrow this ordinary noun right.
  const cfg=d.argumentParserConfig;
  const effect=finite&&d.semanticClass==="effect"&&d.adviceClauseHead===true;
  const procedureObject=effect?"effect":!finite||!d.procedural||h.requiredConcepts?.length?"none":
    cfg?.directObjectCategory==="operation"?"operation":cfg?.directObjectCategory==="recipient"?"recipient":
    d.argumentParser==="container-activity"?"container":
    d.semanticClass==="cleanse"||d.semanticClass==="discard"||cfg?.directObjectDuration?"care":
    d.semanticClass==="avoidance"&&d.defaultForce==="warning"&&d.argumentParser==="object-duration"?"avoidance":
    !cfg?.medicationConditionEffect&&!cfg?.implicitComplement&&!cfg?.directObjectCategory&&
      (cfg?.directObjectRole==="object"||d.argumentParser==="object-duration"||d.argumentParser==="object-time"||d.argumentParser==="object-amount-material")?"direct":"none";
  // A licensed finite advice Activity may own a clock/calendar exactly as it
  // owns an after-Activity. Availability is local syntax, not an executable
  // drug schedule: the selected warning still publishes its Time as an argument.
  const adviceTime=finite&&d.adviceClauseHead===true&&d.semanticClass==="activity";
  const standingTimeEligible=adviceTime||licensedUse==="medication"||licensedUse==="repeat"||licensedUse==="repeat-defined"||licensedUse==="repeat-argument"||dependent||care||product==="supply"||product==="transform";
  return {expels:finite&&!h.requiredConcepts?.length&&d.semanticClass==="expel"&&d.procedural===true&&!d.definesDose,acceptsModal:finite&&(licensedUse==="medication"||care||effect),durationValence:!finite?"none":[PU.Hour,PU.Minute,PU.Second].every(u=>licensesAdministrationDuration(d,"for",u))?"flow":d.argumentParser==="amount-duration"&&d.semanticClass==="cleanse"&&d.procedural===true&&d.acceptsAmount===true&&d.definesDose===true?"contact":d.supportVerb&&d.definesDose&&d.acceptsAmount?"neutral":"none",methodRouteSense:finite?methodRouteSense(d):"",methodIdentity:h.method?.verb??null,implicitDoseReference:finite&&d.semanticClass==="withhold-administration"&&cfg?.medicationConditionEffect==="withhold",verbalActivity,methodManners:finite?methodMannerClass(d):"",procedureObject,material:finite?originalMaterial:'none',courseOperator:!finite?"none":d.semanticClass==="stop"||d.argumentParserConfig?.medicationConditionEffect==="withhold"?"pause":quantity==="repeat-object"?"repeat-object":d.semanticClass==="repeat"?"repeat":"none",adjustment:finite && d.procedural===true && SYMPTOM_ADJUSTMENT_PATIENT_INSTRUCTION_LEADS.has(d.code),carrierRuntime:finite && (d.administrationDurationIntroducers!==undefined?licensesAdministrationDuration(d,"over"):CLINICAL_RATE_ADMINISTRATION_HEADS.has(d.code)),standingTimeEligible,siteSlot:finite?siteSelectionRole(d,h.method):"none",owner:h.source,productSlot:product,method:!!h.method,route:h.route?.code??null,
    use:licensedUse,
    guard:care?(procedureWithoutSelectedDose(h.frame,d)?"care":"requires-local-complement"):"none",
    negative:!finite?"none":use==="withholding"?"intrinsic":isMedicationWithholdingHeadCandidate(d,true)?"switchable":"finite"};
}
