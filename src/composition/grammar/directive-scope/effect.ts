import {adviceEffectNominals} from "../../../advice";
import {readDefaultSymptomDefinition} from "../../../symptom-terminology";
import {AdviceArgumentRole as Role} from "../../../types";
import {boundedPort,deriveBinary,fromLeft,oneOf,slot} from "../../bounded";
import {is} from "../../kernel";
import {clinicalFindingPort} from "../finding";
import {valenceHead} from "../action/certified-ports";
import type {ClinicalAction} from "../action/terms";
import {initialAction} from "../action/initial";
import {discharge} from "../action/discharge";

// A full instruction code (e.g. "may cause …") is distinct from the finding
// code it names. Preserve their shared lexical identity only on an exact
// catalog join, never by reading a different patient clause or matching text
// to a more familiar stock outcome after a custom finding was selected.
const adviceIdentities=new Map<string,typeof adviceEffectNominals[number]>();
for(const row of adviceEffectNominals){
 const coding=readDefaultSymptomDefinition(row.surface)?.coding;
 if(coding?.system&&coding.code&&!adviceIdentities.has(coding.system+"\0"+coding.code))
  adviceIdentities.set(coding.system+"\0"+coding.code,row);
}
export const completedEffect=boundedPort<{directiveMode:"plain"|"permission"|"direction"},ClinicalAction>("directive.completed-effect",{directiveMode:oneOf("plain","permission","direction")});
export const outcomeRule=deriveBinary({id:"directive.effect-selects-finding",left:valenceHead,right:clinicalFindingPort,out:completedEffect,
 leftRequires:[is(slot(valenceHead,"procedureObject"),"effect")],assign:{directiveMode:fromLeft("directiveMode")},selectedInputs:"both",realize:(_f,h,n)=>{
  const finding=n.value,code=finding.argument.coding,alias=code?.system&&code.code?adviceIdentities.get(code.system+"\0"+code.code):undefined;
  const arg={...finding.argument,role:Role.Object,normalized:alias?.lemma??finding.lemma,conceptId:alias?.conceptId??code?.code,
   i18n:{...finding.argument.i18n,...alias?.i18n}};
  return discharge({action:initialAction(h.value)},{source:finding.origin,argument:arg},Role.Object).action;
 }});
