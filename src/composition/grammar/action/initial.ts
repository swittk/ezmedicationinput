import type {ClinicalAction,LexicalHead} from "./terms";
import {definitionCanRepresentPrimaryAdministration} from "../../../instruction-action-terminology";
export function initialAction(h:LexicalHead):ClinicalAction {
    return {head:h,receipts:[],frame:h.frame,directive:h.directive,definition:h.definition,method:h.method,route:h.route,
      attachmentClass:definitionCanRepresentPrimaryAdministration(h.definition)?"administration":"procedure"};
}
