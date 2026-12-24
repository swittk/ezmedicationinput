import {AdviceForce} from "../../../types";
import {definitionCanRepresentPrimaryAdministration} from "../../../instruction-action-terminology";
import {quantityLicense} from "../action/quantity";
import type {LexicalHead} from "../action/terms";

export const supplierKinds=["supply","transform"] as const;
export type ProductLicense=typeof supplierKinds[number]|"receive"|"neither";
/** Intrinsic head valence, not permission to consume a patient's dose. The
 * product rule separately requires selected material on the supplier, an
 * unoccupied recipient, and their actual adjacent relation. Never inspect a
 * standing program or a textual look-around to nominate this slot. */
export function productLicenseForOriginalHead(h:LexicalHead):ProductLicense {
 const d=h.definition,f=h.frame;
 if(f.polarity||f.modality||f.force!==AdviceForce.Sequence||h.directive.dependent||
    h.directive.activityForm==="nonfinite"||h.requiredConcepts?.length)return "neither";
 if(quantityLicense(d)==="preparation"&&
    (d.semanticClass==="prepare"||d.semanticClass==="measure"||d.semanticClass==="transfer"))return d.semanticClass==="prepare"?"transform":"supply";
 return quantityLicense(d)==="medication"&&d.definesDose===true&&definitionCanRepresentPrimaryAdministration(d)&&
   h.method?.headClass==="administration"&&h.method.actionOwner===f?"receive":"neither";
}
