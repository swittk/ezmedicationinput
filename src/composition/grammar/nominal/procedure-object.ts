import {boundedPort,deriveUnary,deriveBinary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {unclassifiedWords} from "./source";
import {magnitude,quantityExtent} from "../quantity/magnitude";
import {is,isOneOf} from "../../kernel";
import {AdviceArgumentRole as R} from "../../../types";
import type {LocalNominal,LexicalHead} from "../action/terms";
import {nominalDeterminer,determined} from "./determiner";
import {valenceHead,lexicalMeasuredHead,actionSlots,flag} from "../action/certified-ports";
import {openValenceSlots,freshActionSlots} from "../action/slot-projection";
import {initialAction} from "../action/initial";
import {discharge} from "../action/discharge";

type ObjectFacet={containerEligible:boolean;nonmedication:boolean};const objectLayout={containerEligible:flag,nonmedication:flag};
export const knownProcedureObject=boundedPort<ObjectFacet,LocalNominal>("nominal.original-concrete-object",objectLayout);
const bare=boundedPort<ObjectFacet,LocalNominal>("nominal.procedure-object",objectLayout);
export const procedureNoun=boundedPort<ObjectFacet,LocalNominal>("nominal.procedure-object-phrase",objectLayout);
function selectedObject(head:LexicalHead,object:LocalNominal){
 const nominal=head.definition.argumentParser==="container-activity"&&object.argument.role!==R.Container?{...object,argument:{...object.argument,role:R.Container}}:object;
 const a=discharge({action:initialAction(head)},nominal,nominal.argument.role).action;
 return {...a,procedureObject:nominal,method:undefined,route:undefined};
}
const procedureValence={use:literal("none"),guard:literal("care"),productSlot:literal("neither"),siteSlot:literal("none"),route:literal(null),method:literal(false),material:literal("governed"),standingTimeEligible:literal(true),localActivityEligible:literal(true)};
export const procedureObjectRules=[
 deriveUnary({id:"nominal.object-reading/"+unclassifiedWords.id,input:unclassifiedWords,out:bare,assign:{containerEligible:literal(true),nonmedication:literal(true)},selectedInputs:"left",
  realize:(_f,n)=>({source:n.value,argument:{role:R.Object,text:n.value.text,span:n.value.range}})}),
 deriveUnary({id:"nominal.object-reading/"+knownProcedureObject.id,input:knownProcedureObject,out:bare,assign:{containerEligible:fromLeft("containerEligible"),nonmedication:fromLeft("nonmedication")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"nominal.unmarked-object",input:bare,out:procedureNoun,assign:{containerEligible:fromLeft("containerEligible"),nonmedication:fromLeft("nonmedication")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 // A count selected by an original concrete noun is not a medication amount
 // or a repeat frequency. A physical medication unit is not an unclassified noun.
 deriveBinary({id:"nominal.counted-procedure-object",left:magnitude,right:bare,out:procedureNoun,
  leftRequires:[is(slot(magnitude,"precision"),"point"),is(slot(magnitude,"positive"),true),is(slot(magnitude,"integral"),"yes")],
  assign:{containerEligible:fromRight("containerEligible"),nonmedication:fromRight("nonmedication")},selectedInputs:"both",realize:(_f,n,o)=>{
    const source=quantityExtent(n.value.source,o.value.source.last,"counted-object");
    return {...o.value,source,argument:{...o.value.argument,role:R.Object,text:source.text,span:source.range,
      normalized:o.value.argument.normalized??o.value.argument.text,quantity:{value:n.value.value!},components:[{role:"head" as const,text:o.value.argument.text}]}};}}),
 deriveBinary({id:"nominal.determined-object",left:nominalDeterminer,right:bare,out:procedureNoun,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{containerEligible:fromRight("containerEligible"),nonmedication:fromRight("nonmedication")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
 // The written finite care head can select a direct ordinary Object
 // before its governed complements. This reading is not a drug recipient.
 deriveBinary({id:"action.select-procedural-object",left:valenceHead,right:procedureNoun,out:actionSlots,leftRequires:[isOneOf(slot(valenceHead,"procedureObject"),"care","container")],excludes:{left:{procedureObject:"container"},right:{containerEligible:false}},
  assign:{...openValenceSlots(),...procedureValence},selectedInputs:"both",realize:(_f,h,n)=>selectedObject(h.value,n.value)}),
 deriveBinary({id:"action.select-nondose-repeat-object",left:lexicalMeasuredHead,right:procedureNoun,out:actionSlots,leftRequires:[isOneOf(slot(lexicalMeasuredHead,"courseOperator"),"repeat","repeat-object")],excludes:{left:{courseOperator:"repeat"},right:{nonmedication:false}},
  assign:{...freshActionSlots(),...procedureValence},selectedInputs:"both",realize:(_f,h,n)=>selectedObject(h.value,n.value)})
];
