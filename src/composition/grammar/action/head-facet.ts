import {CLINICAL_RATE_ADMINISTRATION_HEADS} from "../../../hpsg/lexical-classes";
import {licensesAdministrationDuration} from "../../../instruction-action-terminology";
import {productLicenseForOriginalHead} from "../preparation/valence";
import {quantityLicense} from "./quantity";
import type {LexicalHead} from "./terms";
import type {HeadFacet,HeadUse} from "./certified-ports";
import {affirmativeProcedure,procedureWithoutSelectedDose} from "../../../hpsg/action-binding";
import {isMedicationWithholdingHeadCandidate,definitionCanRepresentPrimaryAdministration} from "../../../instruction-action-terminology";
export function witnessedHead(h:LexicalHead):HeadFacet {
  const d=h.definition,finite=h.directive.activityForm!=="nonfinite" && h.directive.frame===h.frame &&
    !h.frame.polarity && !h.frame.modality && !h.directive.dependent;
  const use:HeadUse=!finite ? "nonfinite" : quantityLicense(d);
  const care=finite && affirmativeProcedure(h.frame,d) && !h.directive.explicit && !h.directive.complementRelation && use!=="withholding";
  return {owner:h.source,carrierRuntime:finite && (d.administrationDurationIntroducers!==undefined?licensesAdministrationDuration(d,"over"):CLINICAL_RATE_ADMINISTRATION_HEADS.has(d.code)),productSlot:productLicenseForOriginalHead(h),method:!!h.method,route:h.route?.code??null,
    use:use!=="medication" || definitionCanRepresentPrimaryAdministration(d) && !h.requiredConcepts?.length ? use:"none",
    guard:care?(procedureWithoutSelectedDose(h.frame,d)?"care":"requires-local-complement"):"none",
    negative:!finite?"none":use==="withholding"?"intrinsic":isMedicationWithholdingHeadCandidate(d,true)?"switchable":"finite"};
}
