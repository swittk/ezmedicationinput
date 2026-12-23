import {boundedPort,deriveUnary,deriveBinary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {unclassifiedWords} from "./source";
import {is,isOneOf} from "../../kernel";
import {AdviceArgumentRole as R} from "../../../types";
import type {LocalNominal} from "../action/terms";
import {nominalDeterminer,determined} from "./determiner";
import {lexicalMeasuredHead,actionSlots,flag} from "../action/certified-ports";
import {freshActionSlots} from "../action/slot-projection";
import {initialAction} from "../action/initial";
import {discharge} from "../action/discharge";

type ObjectFacet={containerEligible:boolean};const objectLayout={containerEligible:flag};
export const knownProcedureObject=boundedPort<ObjectFacet,LocalNominal>("nominal.original-concrete-object",objectLayout);
const bare=boundedPort<ObjectFacet,LocalNominal>("nominal.procedure-object",objectLayout);
export const procedureNoun=boundedPort<ObjectFacet,LocalNominal>("nominal.procedure-object-phrase",objectLayout);
export const procedureObjectRules=[
 deriveUnary({id:"nominal.object-reading/"+unclassifiedWords.id,input:unclassifiedWords,out:bare,assign:{containerEligible:literal(true)},selectedInputs:"left",
  realize:(_f,n)=>({source:n.value,argument:{role:R.Object,text:n.value.text,span:n.value.range}})}),
 deriveUnary({id:"nominal.object-reading/"+knownProcedureObject.id,input:knownProcedureObject,out:bare,assign:{containerEligible:fromLeft("containerEligible")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"nominal.unmarked-object",input:bare,out:procedureNoun,assign:{containerEligible:fromLeft("containerEligible")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"nominal.determined-object",left:nominalDeterminer,right:bare,out:procedureNoun,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{containerEligible:fromRight("containerEligible")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
 // The written finite care head can select a direct ordinary Object
 // before its governed complements. This reading is not a drug recipient.
 deriveBinary({id:"action.select-procedural-object",left:lexicalMeasuredHead,right:procedureNoun,out:actionSlots,leftRequires:[isOneOf(slot(lexicalMeasuredHead,"procedureObject"),"care","container")],excludes:{left:{procedureObject:"container"},right:{containerEligible:false}},
  assign:{...freshActionSlots(),use:literal("none"),guard:literal("care"),productSlot:literal("neither"),siteSlot:literal("none"),route:literal(null),method:literal(false),material:literal("governed"),standingTimeEligible:literal(true)},
  selectedInputs:"both",realize:(_f,h,n)=>{const nominal=h.value.definition.argumentParser==="container-activity"&&n.value.argument.role!==R.Container?{...n.value,argument:{...n.value.argument,role:R.Container}}:n.value;
   const a=discharge({action:initialAction(h.value)},nominal,nominal.argument.role).action;
   return {...a,procedureObject:nominal,method:undefined,route:undefined};}})
];
