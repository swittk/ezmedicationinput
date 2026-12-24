import {boundedPort,deriveUnary,deriveBinary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {objectProductRole,independentObject,governedObjectRole,occupiedOtherObject,type ObjectProductRole} from "../preparation/object-role";
import {presentationNP} from "./presentation";
import {substanceOperand} from "../material/operand";
import {unclassifiedWords} from "./source";
import {magnitude,quantityExtent} from "../quantity/magnitude";
import {is,isOneOf} from "../../kernel";
import {AdviceArgumentRole as R} from "../../../types";
import type {LocalNominal,LexicalHead,ClinicalAction} from "../action/terms";
import {referenceable,qualifiedReference} from "./reference";
import {nominalDeterminer,determinedObject} from "./determiner";
import {valenceHead,lexicalMeasuredHead,actionSlots,flag,openHeadLayout,type OpenHeadFacet} from "../action/certified-ports";
import {openValenceSlots,freshActionSlots,forwardOpenHead} from "../action/slot-projection";
import {initialAction} from "../action/initial";
import {discharge} from "../action/discharge";

// Registered equipment may have extra articles/modifiers. By contrast, only
// a complete original caller-defined noun can override a coinciding Amount
// at a genuinely object-selecting Repeat; adding a count clears that right.
type ObjectFacet={wholeCaller:boolean;operation:boolean;contact:boolean;containerEligible:boolean;nonmedication:boolean};const objectLayout={wholeCaller:flag,operation:flag,contact:flag,containerEligible:flag,nonmedication:flag};
export const knownProcedureObject=boundedPort<ObjectFacet,LocalNominal>("nominal.original-concrete-object",objectLayout);
export const classifiedObject=boundedPort<ObjectFacet,LocalNominal>("nominal.classified-concrete-object",objectLayout);
const bare=boundedPort<ObjectFacet&{declared:boolean},LocalNominal>("nominal.procedure-object",{...objectLayout,declared:flag});
export const procedureNoun=boundedPort<ObjectFacet&ObjectProductRole&{declared:boolean},LocalNominal>("nominal.procedure-object-phrase",{...objectLayout,...objectProductRole,declared:flag});
const objectFacets=(side:typeof fromLeft,whole=side("wholeCaller"))=>({wholeCaller:whole,operation:side("operation"),contact:side("contact"),containerEligible:side("containerEligible"),nonmedication:side("nonmedication")});
/** The same original finite predicate consumes its Object once. Its retained
 * Action can take ordinary adjuncts. A filled concrete Object (including a
 * physical form without a quantity) is not an administering sister. */
type Direct={shareable:boolean};
const direct={shareable:flag};
const directNoun=boundedPort<Direct&ObjectProductRole,LocalNominal>("nominal.direct-object-argument",{...direct,...objectProductRole});
export const directObjectAction=boundedPort<OpenHeadFacet&Direct,ClinicalAction>("action.owned-direct-object",{...openHeadLayout,...direct});
// The surface predicate may also have a medication-withholding sense. An
// overt avoidance Object selects the nondosing warning sense instead. Later
// Time/Activity attach to the same Action using the ordinary open equations.
const avoidanceObject=boundedPort<ObjectProductRole,LocalNominal>("nominal.avoidance-operand",objectProductRole);
function retainObject(head:LexicalHead,n:LocalNominal):ClinicalAction{
 const {action}=discharge({action:initialAction(head)},n,n.argument.role);
 return {...action,procedureObject:n};
}
function selectedObject(head:LexicalHead,object:LocalNominal){
 const nominal=head.definition.argumentParser==="container-activity"&&object.argument.role!==R.Container?{...object,argument:{...object.argument,role:R.Container}}:object;
 const a=discharge({action:initialAction(head)},nominal,nominal.argument.role).action;
 return {...a,procedureObject:nominal,method:undefined,route:undefined};
}
const nonmedicationHead={use:literal("none"),guard:literal("care"),...independentObject,route:literal(null),method:literal(false),standingTimeEligible:literal(true)};
const procedureValence={...occupiedOtherObject,...nonmedicationHead,siteSlot:literal("none"),material:literal("governed")};
// An explicitly selected diagnostic/equipment Object has a local operating
// setting. Neither the procedure nor that setting is a medication order.
export const operationalAction=boundedPort<OpenHeadFacet,ClinicalAction>("action.owned-operational-object",openHeadLayout);
export const procedureObjectRules=[
 deriveBinary({id:"action.select-operational-object",left:lexicalMeasuredHead,right:procedureNoun,out:operationalAction,
  leftRequires:[is(slot(lexicalMeasuredHead,"procedureObject"),"operation")],rightRequires:[is(slot(procedureNoun,"operation"),true)],
  assign:{...forwardOpenHead(),...nonmedicationHead},selectedInputs:"both",realize:(_f,h,n)=>selectedObject(h.value,n.value)}),
 deriveUnary({id:"action.continue-operational-object",input:operationalAction,out:actionSlots,
  assign:{...freshActionSlots(),...occupiedOtherObject},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveUnary({id:"nominal.original-concrete-noun",input:knownProcedureObject,out:classifiedObject,assign:objectFacets(fromLeft),selectedInputs:"left",realize:(_f,n)=>n.value}),
 // A concrete nonmedication noun can have an authored descriptive compound. Its
 // unclassified modifier doesn't create a new material, patient or drug.
 // The noun's original coding (if any) still belongs to the head only.
 deriveBinary({id:"nominal.described-concrete-head",left:unclassifiedWords,right:knownProcedureObject,out:classifiedObject,
  rightRequires:[is(slot(knownProcedureObject,"nonmedication"),true)],assign:objectFacets(fromRight,literal(false)),selectedInputs:"both",realize:(_f,m,n)=>{
    const source=quantityExtent(m.value,n.value.source.last,"described-object");
    return {...n.value,source,argument:{...n.value.argument,text:source.text,span:source.range,i18n:undefined,
     normalized:source.text,components:[{role:"qualifier" as const,text:m.value.text},{role:"head" as const,text:n.value.argument.text,coding:n.value.argument.coding}]}};}}),
 deriveUnary({id:"nominal.object-reading/"+unclassifiedWords.id,input:unclassifiedWords,out:bare,assign:{wholeCaller:literal(false),declared:literal(false),operation:literal(false),contact:literal(false),containerEligible:literal(true),nonmedication:literal(true)},selectedInputs:"left",
  realize:(_f,n)=>({source:n.value,argument:{role:R.Object,text:n.value.text,span:n.value.range}})}),
 deriveUnary({id:"nominal.object-reading/"+knownProcedureObject.id,input:classifiedObject,out:bare,assign:{...objectFacets(fromLeft),declared:literal(true)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"nominal.unmarked-object",input:bare,out:procedureNoun,assign:{...independentObject,declared:fromLeft("declared"),...objectFacets(fromLeft)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 // A count selected by an original concrete noun is not a medication amount
 // or a repeat frequency. A physical medication unit is not an unclassified noun.
 deriveBinary({id:"nominal.counted-procedure-object",left:magnitude,right:bare,out:procedureNoun,
  leftRequires:[is(slot(magnitude,"precision"),"point"),is(slot(magnitude,"positive"),true),is(slot(magnitude,"integral"),"yes")],
  assign:{...independentObject,declared:fromRight("declared"),...objectFacets(fromRight,literal(false))},selectedInputs:"both",realize:(_f,n,o)=>{
    const source=quantityExtent(n.value.source,o.value.source.last,"counted-object");
    return {...o.value,source,argument:{...o.value.argument,role:R.Object,text:source.text,span:source.range,
      normalized:o.value.argument.normalized??o.value.argument.text,quantity:{value:n.value.value!},components:o.value.argument.components??[{role:"head" as const,text:o.value.argument.text}]}};}}),
 deriveBinary({id:"nominal.determined-object",left:nominalDeterminer,right:bare,out:procedureNoun,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{...independentObject,declared:fromRight("declared"),...objectFacets(fromRight,literal(false))},selectedInputs:"both",realize:(_f,d,n)=>determinedObject(d.value,n.value)}),
 // Possessives select the same registered nominal role as the bare noun.
 // The shared noun reference construction owns order and morphology.
 deriveUnary({id:"nominal.referenceable-recipient",input:knownProcedureObject,out:referenceable,requires:[is(slot(knownProcedureObject,"contact"),true)],
  assign:{kind:literal("recipient")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"nominal.qualified-recipient",input:qualifiedReference,out:procedureNoun,requires:[is(slot(qualifiedReference,"kind"),"recipient")],
  assign:{...independentObject,declared:literal(true),wholeCaller:literal(false),operation:literal(false),contact:literal(true),containerEligible:literal(false),nonmedication:literal(true)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 // Communication selects a registered clinical contact. Physical contact
 // with an object or device is not an instruction to contact a clinician.
 deriveBinary({id:"action.select-clinical-recipient",left:valenceHead,right:procedureNoun,out:actionSlots,leftRequires:[is(slot(valenceHead,"procedureObject"),"recipient")],rightRequires:[is(slot(procedureNoun,"contact"),true)],
  assign:{...openValenceSlots(),...procedureValence},selectedInputs:"both",realize:(_f,h,n)=>selectedObject(h.value,n.value)}),
 deriveUnary({id:"nominal.avoidance-noun",input:procedureNoun,out:avoidanceObject,assign:{productSlot:fromLeft("productSlot")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"nominal.avoidance-substance",input:substanceOperand,out:avoidanceObject,assign:independentObject,selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"action.govern-avoidance-operand",left:lexicalMeasuredHead,right:avoidanceObject,out:actionSlots,
  leftRequires:[is(slot(lexicalMeasuredHead,"procedureObject"),"avoidance")],
  assign:{...freshActionSlots(),...governedObjectRole,...occupiedOtherObject,use:literal("warning"),guard:literal("none"),negative:literal("none"),standingTimeEligible:literal(true)},
  selectedInputs:"both",realize:(_f,h,n)=>retainObject(h.value,n.value)}),
 // The selected Object is the predicate’s actual referent. It cannot
 // simultaneously consume a preceding preparation as another implicit object.
 // Actual anaphoric medication themes retain their own registered product right.
 deriveUnary({id:"nominal.direct-concrete-argument",input:procedureNoun,out:directNoun,
  assign:{productSlot:fromLeft("productSlot"),shareable:fromLeft("nonmedication")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 // The selected drug form is a direct material Object, not an Amount,
 // a new administration, or evidence that it refers to a prior preparation.
 deriveUnary({id:"nominal.direct-presentation-argument",input:presentationNP,out:directNoun,assign:{...independentObject,shareable:literal(true)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"nominal.direct-qualified-presentation",input:qualifiedReference,out:directNoun,requires:[is(slot(qualifiedReference,"kind"),"presentation")],assign:{...independentObject,shareable:literal(true)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"action.govern-direct-object",left:lexicalMeasuredHead,right:directNoun,out:directObjectAction,
  leftRequires:[is(slot(lexicalMeasuredHead,"procedureObject"),"direct")],assign:{...forwardOpenHead(),...governedObjectRole,shareable:fromRight("shareable")},
  selectedInputs:"both",realize:(_f,h,n)=>retainObject(h.value,n.value)}),
 deriveUnary({id:"action.continue-original-object",input:directObjectAction,out:actionSlots,
  assign:{...freshActionSlots(),...occupiedOtherObject},selectedInputs:"left",realize:(_f,h)=>h.value}),
 // The written finite care head can select a direct ordinary Object
 // before its governed complements. This reading is not a drug recipient.
 deriveBinary({id:"action.select-procedural-object",left:valenceHead,right:procedureNoun,out:actionSlots,leftRequires:[isOneOf(slot(valenceHead,"procedureObject"),"care","container")],excludes:{left:{procedureObject:"container"},right:{containerEligible:false}},
  assign:{...openValenceSlots(),...procedureValence},selectedInputs:"both",realize:(_f,h,n)=>selectedObject(h.value,n.value)}),
 deriveBinary({id:"action.select-nondose-repeat-object",declaredArgument:{side:"right",slot:"wholeCaller"},left:lexicalMeasuredHead,right:procedureNoun,out:actionSlots,leftRequires:[isOneOf(slot(lexicalMeasuredHead,"courseOperator"),"repeat","repeat-object")],excludes:{left:{courseOperator:"repeat"},right:{nonmedication:false}},
  assign:{...freshActionSlots(),...procedureValence},selectedInputs:"both",realize:(_f,h,n)=>selectedObject(h.value,n.value)})
];
