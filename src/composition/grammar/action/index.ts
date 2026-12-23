import type {GrammarFamily} from "../../family";
import { actionMember } from "./member";
import { actionLexicalReceipts } from "./lexicon";
import { actionLexicalPorts } from "./terms";
export {actionLexicalReceipts} from "./lexicon";
export {clinicalActionPort,actionPortKey,actionLexicalPorts,type ClinicalAction} from "./terms";
import {binary,unary} from "../../kernel";
import {clinicalActionPort,headPort,routePort,type ClinicalAction} from "./terms";
import {definitionCanRepresentPrimaryAdministration} from "../../../instruction-action-terminology";
import {openRules,openPort} from "./discharge";
import {selectQuantity} from "./quantity";
import {selectSite} from "./site";
import {nominalRules} from "./arguments";

export const actionRules=[
  unary({id:"action.head",input:headPort,out:clinicalActionPort,apply:({value:h}):ClinicalAction|undefined=>{
    if(h.requiredConcepts?.length)return;
    return {head:h,receipts:[],frame:h.frame,directive:h.directive,definition:h.definition,method:h.method,route:h.route,
      attachmentClass:definitionCanRepresentPrimaryAdministration(h.definition)?"administration":"procedure"};
  }}),
  ...openRules, ...nominalRules, selectQuantity, selectSite,
  binary({id:"action.route",left:openPort,right:routePort,out:clinicalActionPort,
    apply:({value:{action:a,carrier}},{value:r})=>a.method&&(!a.route||a.route.code===r.route.code)?
      {...a,carrier,route:r.route,receipts:[...a.receipts??[],r.route]}:undefined})
];

export const actionGrammar: GrammarFamily = {lexicalPorts:actionLexicalPorts, lexicalReceipts:actionLexicalReceipts, phraseRules:[...actionRules,actionMember]};
