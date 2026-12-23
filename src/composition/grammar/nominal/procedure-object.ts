import {boundedPort,deriveUnary,deriveBinary,literal,slot} from "../../bounded";
import {unclassifiedWords} from "./source";
import {is} from "../../kernel";
import {AdviceArgumentRole as R} from "../../../types";
import type {LocalNominal} from "../action/terms";
import {nominalDeterminer,determined} from "./determiner";
import {lexicalMeasuredHead,actionSlots} from "../action/certified-ports";
import {freshActionSlots} from "../action/slot-projection";
import {initialAction} from "../action/initial";
import {discharge} from "../action/discharge";

export const knownProcedureObject=boundedPort<{},LocalNominal>("nominal.original-concrete-object",{});
const bare=boundedPort<{},LocalNominal>("nominal.procedure-object",{});
export const procedureNoun=boundedPort<{},LocalNominal>("nominal.procedure-object-phrase",{});
export const procedureObjectRules=[
 deriveUnary({id:"nominal.object-reading/"+unclassifiedWords.id,input:unclassifiedWords,out:bare,assign:{},selectedInputs:"left",
  realize:(_f,n)=>({source:n.value,argument:{role:R.Object,text:n.value.text,span:n.value.range}})}),
 deriveUnary({id:"nominal.object-reading/"+knownProcedureObject.id,input:knownProcedureObject,out:bare,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"nominal.unmarked-object",input:bare,out:procedureNoun,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"nominal.determined-object",left:nominalDeterminer,right:bare,out:procedureNoun,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
 // The written finite care head can select a direct ordinary Object
 // before its governed complements. This reading is not a drug recipient.
 deriveBinary({id:"action.select-procedural-object",left:lexicalMeasuredHead,right:procedureNoun,out:actionSlots,leftRequires:[is(slot(lexicalMeasuredHead,"procedureObject"),"care")],
  assign:{...freshActionSlots(),use:literal("none"),guard:literal("care"),productSlot:literal("neither"),siteSlot:literal("none"),route:literal(null),method:literal(false),material:literal("governed"),standingTimeEligible:literal(true)},
  selectedInputs:"both",realize:(_f,h,n)=>{const a=discharge({action:initialAction(h.value)},n.value,n.value.argument.role).action;
   return {...a,procedureObject:n.value,method:undefined,route:undefined};}})
];
